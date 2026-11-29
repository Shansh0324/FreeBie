/**
 * The analysis service rejected the photo itself; the message is safe to show the user.
 */
export class PhotoRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoRejectedError';
  }
}

export class SkinToneService {
  private static readonly API_URL = process.env.SKIN_TONE_API_URL || 'http://localhost:8000/api/v1/analyze';
  private static readonly MAX_RETRIES = 3;
  private static readonly INITIAL_BACKOFF_MS = 1000;

  /**
   * Analyzes an image buffer using the Python Skin Tone Analysis API.
   * Implements exponential backoff for retries.
   */
  static async analyzeImage(buffer: Buffer, mimetype: string, filename: string = 'upload.jpg'): Promise<any> {
    let attempt = 0;
    
    while (attempt < this.MAX_RETRIES) {
      try {
        const formData = new FormData();
        const blob = new Blob([new Uint8Array(buffer)], { type: mimetype });
        formData.append('file', blob, filename);

        const response = await fetch(this.API_URL, {
          method: 'POST',
          body: formData,
        });

        // 4xx means the photo itself can't be analyzed (no face, too dark...); retrying won't help
        if (response.status >= 400 && response.status < 500) {
          const body: any = await response.json().catch(() => ({}));
          throw new PhotoRejectedError(typeof body.detail === 'string' ? body.detail : 'The photo could not be analyzed.');
        }

        if (!response.ok) {
          throw new Error(`Skin Tone API failed with status ${response.status}: ${await response.text()}`);
        }

        const data = await response.json();
        return data; // Expected to match the JSON schema from Python service
      } catch (error: any) {
        if (error instanceof PhotoRejectedError) throw error;
        attempt++;
        console.error(`[SkinToneService] Attempt ${attempt} failed:`, error.message);
        
        if (attempt >= this.MAX_RETRIES) {
          throw new Error(`Skin Tone API failed after ${this.MAX_RETRIES} attempts. Last error: ${error.message}`);
        }

        // Exponential backoff
        const backoffTime = this.INITIAL_BACKOFF_MS * Math.pow(2, attempt - 1);
        console.log(`[SkinToneService] Retrying in ${backoffTime}ms...`);
        await new Promise(resolve => setTimeout(resolve, backoffTime));
      }
    }
  }
}
