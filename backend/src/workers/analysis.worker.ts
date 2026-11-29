import { chatEvents, CHAT_EVENTS, ImageUploadPayload } from '../events/chat.events';
import { CloudinaryService } from '../services/cloudinary.service';
import { SkinToneService, PhotoRejectedError } from '../services/skinTone.service';
import { SkinToneAnalysis } from '../models/SkinToneAnalysis';
import { ChatAttachment } from '../models/ChatAttachment';
import { UserProfile } from '../models/UserProfile';

export function startAnalysisWorker() {
  chatEvents.on(CHAT_EVENTS.IMAGE_UPLOADED, async (payload: ImageUploadPayload) => {
    try {
      const { analysisId, messageId, buffer, mimetype, filename } = payload;
      
      // Mark as processing
      await SkinToneAnalysis.findByIdAndUpdate(analysisId, { status: 'processing' });

      // Run Cloudinary upload and Python API analysis in parallel
      const [cloudinaryResult, analysisResult] = await Promise.allSettled([
        CloudinaryService.uploadImageBuffer(buffer),
        SkinToneService.analyzeImage(buffer, mimetype, filename)
      ]);

      if (cloudinaryResult.status === 'rejected') {
        console.error('[AnalysisWorker] Cloudinary upload failed:', cloudinaryResult.reason);
      }

      if (analysisResult.status === 'rejected') {
        console.error('[AnalysisWorker] Skin Tone Analysis failed:', analysisResult.reason);
        const failure_reason = analysisResult.reason instanceof PhotoRejectedError ? analysisResult.reason.message : undefined;
        await SkinToneAnalysis.findByIdAndUpdate(analysisId, { status: 'failed', failure_reason });
        chatEvents.emit(CHAT_EVENTS.ANALYSIS_FAILED, { analysisId, messageId, error: analysisResult.reason });
        return;
      }

      // Success
      const analysisData = analysisResult.value;
      const imageUrl = cloudinaryResult.status === 'fulfilled' ? cloudinaryResult.value.url : '';

      // Update Analysis record
      const analysisDoc = await SkinToneAnalysis.findByIdAndUpdate(analysisId, {
        status: 'completed',
        skinTone: analysisData.skinTone,
        undertone: analysisData.undertone,
        season: analysisData.season,
        confidence: analysisData.confidence,
        dominantColors: analysisData.dominantColors,
        metrics: analysisData.metrics,
      }, { new: true });

      // Update UserProfile if possible
      if (analysisDoc && analysisDoc.user_id) {
        await UserProfile.findOneAndUpdate(
          { user_id: analysisDoc.user_id },
          {
            $set: {
              skin_tone_profile: {
                skinTone: analysisData.skinTone,
                undertone: analysisData.undertone,
                season: analysisData.season,
                confidence: analysisData.confidence,
                dominantColors: analysisData.dominantColors,
              }
            }
          },
          { upsert: true, new: true }
        );
      }

      // Create Attachment record
      if (imageUrl) {
        await ChatAttachment.create({
          message_id: messageId,
          imageType: 'skin_tone',
          imageUrl: imageUrl,
          analysis_id: analysisId
        });
      }

      const pct = (value: any) => (typeof value === 'number' ? `${Math.round(value * 100)}%` : '?');
      console.log(
        `[AnalysisWorker] Analysis ${analysisId} completed: ${analysisData.skinTone} (${pct(analysisData.confidence?.tone)}) / ` +
        `${analysisData.undertone} (${pct(analysisData.confidence?.undertone)}) / ${analysisData.season}`
      );
      chatEvents.emit(CHAT_EVENTS.SKIN_ANALYSIS_COMPLETED, { analysisId, messageId, data: analysisData });
      
    } catch (error) {
      console.error('[AnalysisWorker] Fatal error:', error);
      // Without this, the waiting chat stream would sit until its 30s timeout
      await SkinToneAnalysis.findByIdAndUpdate(payload.analysisId, { status: 'failed' }).catch(() => {});
      chatEvents.emit(CHAT_EVENTS.ANALYSIS_FAILED, { analysisId: payload.analysisId, messageId: payload.messageId, error });
    }
  });
  
  console.log('[AnalysisWorker] Started listening for IMAGE_UPLOADED events.');
}
