/// <reference types="multer" />
import { ApiError } from '../../utils/ApiError';
// @ts-ignore
import { Client, handle_file } from '@gradio/client';

export type GarmentType = 'upper_body' | 'lower_body' | 'dresses';

export interface TryOnOptions {
  garmentDescription: string;
  garmentType: GarmentType;
  onProgress?: (message: string, provider: string) => void;
}

export interface TryOnResult {
  imageUrl: string;
  provider: string;
}

interface TryOnProvider {
  name: string;
  space: string;
  timeoutMs: number;
  supports: (garmentType: GarmentType) => boolean;
  run: (client: any, human: Blob, garment: Blob, opts: TryOnOptions) => any;
}

// Free Hugging Face Spaces, tried in order. Each one runs on shared ZeroGPU hardware,
// so any of them can be queued, out of quota or down at a given moment.
const PROVIDERS: TryOnProvider[] = [
  {
    name: 'IDM-VTON',
    space: 'yisol/IDM-VTON',
    timeoutMs: 120_000,
    // IDM-VTON is trained on upper-body garments only
    supports: (garmentType) => garmentType === 'upper_body',
    run: (client, human, garment, opts) =>
      client.submit('/tryon', {
        dict: { background: handle_file(human), layers: [], composite: null },
        garm_img: handle_file(garment),
        garment_des: opts.garmentDescription,
        is_checked: true,
        is_checked_crop: false,
        denoise_steps: 25,
        seed: 42,
      }),
  },
  {
    name: 'Leffa',
    space: 'franciszzj/Leffa',
    timeoutMs: 120_000,
    supports: () => true,
    run: (client, human, garment, opts) =>
      client.submit('/leffa_predict_vt', {
        src_image_path: handle_file(human),
        ref_image_path: handle_file(garment),
        ref_acceleration: false,
        step: 30, // Leffa's minimum
        scale: 2.5,
        seed: 42,
        vt_model_type: opts.garmentType === 'upper_body' ? 'viton_hd' : 'dress_code',
        vt_garment_type: opts.garmentType,
        vt_repaint: false,
      }),
  },
  {
    name: 'OOTDiffusion',
    space: 'levihsu/OOTDiffusion',
    timeoutMs: 120_000,
    supports: () => true,
    run: (client, human, garment, opts) =>
      opts.garmentType === 'upper_body'
        ? client.submit('/process_hd', {
            vton_img: handle_file(human),
            garm_img: handle_file(garment),
            n_samples: 1,
            n_steps: 20,
            image_scale: 2,
            seed: -1,
          })
        : client.submit('/process_dc', {
            vton_img: handle_file(human),
            garm_img: handle_file(garment),
            category: opts.garmentType === 'lower_body' ? 'Lower-body' : 'Dress',
            n_samples: 1,
            n_steps: 20,
            image_scale: 2,
            seed: -1,
          }),
  },
];

// Spaces in these states will not answer, so they are skipped without waiting for a timeout
const DEAD_SPACE_STAGES = ['RUNTIME_ERROR', 'BUILD_ERROR', 'CONFIG_ERROR', 'PAUSED', 'STOPPED', 'NO_APP_FILE'];

export class AiService {
  async generateTryOn(userImage: Express.Multer.File, garmentUrl: string, opts: TryOnOptions): Promise<TryOnResult> {
    const garmentRes = await fetch(garmentUrl);
    if (!garmentRes.ok) {
      throw new ApiError(400, 'Could not download the garment image.');
    }
    const garmentBlob = await garmentRes.blob();
    const humanBlob = new Blob([new Uint8Array(userImage.buffer)], { type: userImage.mimetype });

    const token = this.getHfToken();
    if (!token) {
      console.warn('[AI Service] HF_API_TOKEN is not set; using anonymous Hugging Face quota (slow, low priority).');
    }

    const candidates = PROVIDERS.filter((p) => p.supports(opts.garmentType));
    const failures: string[] = [];

    for (const provider of candidates) {
      if (!(await this.isSpaceAlive(provider.space))) {
        console.warn(`[AI Service] Skipping ${provider.name}: Space is not running.`);
        failures.push(`${provider.name}: not running`);
        continue;
      }

      try {
        opts.onProgress?.(`Connecting to ${provider.name}...`, provider.name);
        const imageUrl = await this.runProvider(provider, humanBlob, garmentBlob, opts, token);
        console.log(`[AI Service] Try-on succeeded with ${provider.name}`);
        return { imageUrl, provider: provider.name };
      } catch (error: any) {
        const reason = error?.message || String(error);
        console.warn(`[AI Service] ${provider.name} failed: ${reason}`);
        failures.push(`${provider.name}: ${reason}`);
      }
    }

    console.error('[AI Service] All try-on providers failed:', failures);
    throw new ApiError(503, 'All try-on servers are busy right now. Please try again in a few minutes.');
  }

  private async runProvider(
    provider: TryOnProvider,
    human: Blob,
    garment: Blob,
    opts: TryOnOptions,
    token: `hf_${string}` | undefined
  ): Promise<string> {
    let client: any;
    let job: any;
    let timer: NodeJS.Timeout | undefined;
    let abandoned = false;

    const cleanup = () => {
      try {
        job?.cancel?.()?.catch?.(() => undefined);
        client?.close?.();
      } catch {
        // Closing an already-broken connection can throw; nothing left to clean up
      }
    };

    const work = (async () => {
      client = await Client.connect(provider.space, {
        events: ['data', 'status'],
        ...(token ? { token } : {}),
      });
      // Timed out while still connecting: don't queue a job nobody is waiting for
      if (abandoned) {
        cleanup();
        throw new Error('abandoned');
      }
      job = provider.run(client, human, garment, opts);

      for await (const event of job) {
        if (abandoned) break;
        if (event.type === 'status') {
          if (event.stage === 'error') {
            throw new Error(typeof event.message === 'string' ? event.message : 'Space returned an error');
          }
          if (event.stage === 'pending' && typeof event.position === 'number') {
            opts.onProgress?.(`In queue on ${provider.name} (position ${event.position + 1})...`, provider.name);
          } else if (event.stage === 'generating') {
            opts.onProgress?.(`Generating with ${provider.name}...`, provider.name);
          }
        } else if (event.type === 'data') {
          const url = this.extractImageUrl(event.data);
          if (!url) throw new Error('Space returned no image');
          return url;
        }
      }
      throw new Error('Space closed the connection without a result');
    })();

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${provider.timeoutMs / 1000}s`)),
        provider.timeoutMs
      );
    });

    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
      abandoned = true;
      work.catch(() => undefined);
      // Free our queue slot on the Space if we gave up on it
      cleanup();
    }
  }

  /**
   * Pulls the output image URL from a Space's response.
   * IDM-VTON and Leffa return [image, ...]; OOTDiffusion returns a gallery [[{ image, caption }]].
   */
  private extractImageUrl(data: unknown): string | null {
    const first = Array.isArray(data) ? data[0] : data;
    const item = Array.isArray(first) ? first[0] : first;
    if (!item) return null;
    if (typeof item === 'string') return item;
    const file = (item as any).image ?? item;
    return typeof file === 'string' ? file : file?.url ?? null;
  }

  private async isSpaceAlive(space: string): Promise<boolean> {
    try {
      const res = await fetch(`https://huggingface.co/api/spaces/${space}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return true; // Can't tell; let the real request decide
      const info: any = await res.json();
      const stage: string | undefined = info?.runtime?.stage;
      return !stage || !DEAD_SPACE_STAGES.includes(stage);
    } catch {
      return true;
    }
  }

  private getHfToken(): `hf_${string}` | undefined {
    const token = process.env.HF_API_TOKEN?.trim();
    return token && token.startsWith('hf_') ? (token as `hf_${string}`) : undefined;
  }
}

/**
 * Maps a product's category/title to the garment type the try-on models expect.
 */
export function detectGarmentType(...hints: Array<string | undefined>): GarmentType {
  const text = hints.filter(Boolean).join(' ').toLowerCase();
  if (/\b(dress|dresses|gown|jumpsuit|saree|sari|kurti|lehenga)\b/.test(text)) return 'dresses';
  if (/\b(pant|pants|jean|jeans|trouser|trousers|short|shorts|skirt|skirts|jogger|joggers|leggings|chinos|cargo)\b/.test(text)) {
    return 'lower_body';
  }
  return 'upper_body';
}

export const aiService = new AiService();
export default aiService;
