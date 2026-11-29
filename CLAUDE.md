# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

FreeBie is an AI fashion stylist + e-commerce app, built as a monorepo of independent services. There is no root-level build or workspace tooling: each directory has its own dependencies, `.env` (copy from `.env.example`), and run command.

| Directory | Stack | Port | Run |
|---|---|---|---|
| `frontend/` | React Native, Expo 58, Expo Router | Expo bundler | `npm install && npx expo start -c` |
| `backend/` | Node 18+, Express, TypeScript, MongoDB/Mongoose | 5000 | `npm install && npm run dev` |
| `skinToneAnalysis/` | Python 3.11+, FastAPI, MediaPipe, BiSeNet, XGBoost | 8000 | `uvicorn main:app --host 0.0.0.0 --port 8000 --reload` |
| `aiMeasurementSystem/` | Python 3.10+, FastAPI, MediaPipe, SMPL | 8001 | `uvicorn main:app --host 0.0.0.0 --port 8001 --reload` |
| `aiVoiceAssistant/` | Python, FastAPI, Sarvam AI TTS | 8002 | `python main.py` |

Each Python service uses its own venv (`python -m venv .venv`, then `pip install -r requirements.txt`). Run uvicorn and pytest from inside the service directory, because entrypoints load paths relative to it (for example, `aiMeasurementSystem/main.py` opens `configs/app.yaml`).

## Commands

**Backend** (`backend/`)
- `npm run dev`: ts-node-dev with respawn (transpile-only, so type errors don't stop it)
- `npm run build`: `tsc` to `dist/`. `npm run typecheck` type-checks without emitting.
- `npm run seed:products`: seeds products from `src/seeds/*.json`
- `npm run order:status -- <orderNumber> <packed|shipped|out_for_delivery|delivered|cancelled> [note]`: moves an order along its fulfilment flow (there is no admin panel; `PATCH /orders/:id/status` needs an admin user). Uses the same transition rules, stock release and customer notification as the API.
- There is no test runner and no linter. `src/test-ai.ts` is an ad-hoc script.

**Frontend** (`frontend/`)
- `npm start` / `npm run android` / `npm run ios`
- Type-check: `npx tsc --noEmit`. There is no test runner and no linter.

**Python services** (pytest is in each `requirements.txt`)
- `pytest` runs all tests for that service.
- Run one test: `pytest tests/unit/test_calibration.py::test_name`
- `skinToneAnalysis/` tests are flat (`tests/test_api.py`, `tests/test_cv.py`). `aiMeasurementSystem/` and `aiVoiceAssistant/` split them into `tests/unit/` and `tests/integration/`.

## Architecture

### Request topology
The mobile app talks to two backends:
- **Most traffic** goes to the Node backend at `/api/v1/freebie/*`. The base URL comes from `frontend/src/config/api.ts`, which reads `EXPO_PUBLIC_API_BASE_URL` first. If that's unset, it auto-detects the dev machine's LAN IP from the Expo host URI, falling back to `10.0.2.2` on the Android emulator and `localhost` on iOS.
- **Body measurement and avatar generation** skip the Node backend. `app/measurement-camera.tsx` and `app/avatar-viewer.tsx` call `aiMeasurementSystem` directly at `MEASUREMENT_API_URL` (`EXPO_PUBLIC_MEASUREMENT_API_URL`, else `http://<dev host>:8001/api/v1`) with plain axios, never the authed client. Results are saved to the backend via `PUT /profile/measurements` / `PUT /profile/avatar`; from a chat, `POST /chat/message/measurement-callback-stream` also saves them and makes the LLM reply.

The Node backend calls `skinToneAnalysis` at `SKIN_TONE_API_URL` (default `http://localhost:8000/api/v1/analyze`). Nothing in the repo calls `aiVoiceAssistant` yet.

### Backend layout
- `src/modules/<feature>/` (auth, user, product, cart, wishlist, order, address, notification, profile, wardrobe, ai, upload) uses `*.routes.ts → *.controller.ts → *.service.ts` (small modules define handlers inline in the routes file), with zod schemas applied by `validate()` in the route. New features follow this pattern.
- Chat is the exception: `src/routes/chat.routes.ts` → `src/controllers/chat.controller.ts`, with services in `src/services/`. Its handlers send their own JSON/SSE responses instead of throwing `ApiError`.
- All routers are mounted on one router in `src/app.ts` under `/api/v1/freebie`, behind the global `apiLimiter`. `GET /health` reports DB state. `trust proxy` comes from `TRUST_PROXY`.
- Conventions: throw `ApiError` inside `asyncHandler`; respond with `new ApiResponse(status, data, message)`; scope every query by `req.userId` (never trust ids from the body for ownership); use `assertObjectId`/`escapeRegex`/`parsePagination` from `utils/query.ts`; single image uploads go through `imageUpload` in `middleware/upload.middleware.ts` (10MB, images only). `validate()` turns the first zod issue into the error message, so write schema messages the app can show as-is. In production, 5xx messages are replaced by a generic one.
- Rate limits (`middleware/rateLimit.middleware.ts`): global `apiLimiter`, `aiLimiter` on chat answers and try-on (paid/quota-limited AI), and a separate `refreshLimiter` for `/auth/refresh`.
- `server.ts` refuses to start without a DB connection and shuts down gracefully (closes HTTP, then Mongo) on SIGTERM/SIGINT and fatal errors.
- `src/config/app.ts` validates env vars with zod at startup and **throws if a required var is missing**: Mongo, the three 32+ char JWT secrets, SMTP `MAIL_*`, and `CLIENT_URL`. AI and Cloudinary keys are read straight from `process.env` and are not validated there.

### Commerce flow (the server is the source of truth)
- **Cart**: the client sends only `{ productId, size, quantity }`; name, price and stock always come from `Product`. Every cart endpoint returns the full priced cart (`items` with `maxQuantity`/`inStock`, `itemCount`, `subtotal`). `Product.sizes` (default S–XXL) limits valid sizes.
- **Checkout**: `POST /orders/checkout { addressId }` builds the order from the server-side cart, reserves stock with conditional `$inc` updates (rolled back on any failure, since Mongo transactions aren't assumed), copies the address onto the order, empties the cart and creates a notification. There is no payment step; delivery is free (`SHIPPING_FEE` in `order.service.ts`).
- **Order status** follows `ORDER_STATUS_FLOW` in `models/Order.ts` (placed → packed → shipped → out_for_delivery → delivered; cancel allowed while placed/packed). Every change appends to `statusHistory`, which the app renders as the tracking timeline. Cancelling returns stock.
- **Notifications** (`modules/notification`) are created server-side by order and try-on events through `notificationService.notify()`, which never throws. They expire after 90 days (TTL index).
- **Reviews**: one per user per product (`comments.userId`); the rating average is updated atomically with a pipeline update; `verifiedPurchase` is set when the user has a delivered order containing the product.
- Deleting an account anonymises the user (freeing the email) and purges their personal data (`modules/user/user.cleanup.ts`); orders are kept.

### Chat / AI pipeline
- `services/aiProvider.service.ts` holds the "Tailo" system prompt. It calls Gemini (`@google/genai`) with a `search_products_online` function-calling tool backed by `services/serp.service.ts` (SerpAPI). Mistral is also wired in. The prompt's formatting rules are tuned for the frontend's markdown renderer, so changing them changes how chat looks.
- Streaming responses are SSE (`text/event-stream`) from `ChatController.streamMessage` and `measurementCallbackStream`. The frontend consumes them with `react-native-sse`.
- **Image analysis is async through an in-process EventEmitter** (`events/chat.events.ts`). `sendImageMessage` creates a `SkinToneAnalysis` doc and emits `IMAGE_UPLOADED`. `workers/analysis.worker.ts`, started from `server.ts`, uploads to Cloudinary and calls the Python skin-tone API in parallel, updates `UserProfile.skin_tone_profile`, and emits `SKIN_ANALYSIS_COMPLETED` or `ANALYSIS_FAILED`. `streamMessage` waits on those events before generating. Because this lives in one process, it won't work across multiple backend instances.
- `services/chatMemory.service.ts` builds the conversation history (last 30 messages) that goes into prompts. Product search (`serp.service.ts`) returns an empty list when `SERPAPI_KEY` is missing or the call fails; it never invents products.
- Every chat lookup is scoped to the caller: conversations by `user_id`, feedback only on messages in the caller's conversations, skin tone analyses by `user_id`.
- Style data (skin tone, measurements, 3D avatar) lives in `UserProfile` and is read and written through `modules/profile` (`GET /profile`, `PUT /profile/measurements`, `PUT /profile/avatar`). `measurement_profile.recommended_sizes` is a map keyed by the size-chart categories in `aiMeasurementSystem/configs/size_charts.yaml` (`shirt`, `t_shirt`, `jeans`).
- Virtual try-on (`modules/ai`) runs as a background job over free Hugging Face Spaces with fallbacks (IDM-VTON → Leffa → OOTDiffusion); the app polls `GET /ai/try-on/:jobId`. It only fetches garment images that belong to the product. Without `HF_API_TOKEN` the anonymous ZeroGPU quota runs out quickly.

### Frontend layout
- Expo Router file-based routes are in `app/`. `(auth)` and `(main)` are route groups (`(main)` is the bottom-tab navigator). The redirect between them is in `app/_layout.tsx`, based on `useAuthStore`.
- `src/` is imported through the `@/` alias (defined in both `babel.config.js` and `tsconfig.json`).
- API layer: `src/api/axios/client.ts` holds the axios instance. `interceptors.ts` attaches the bearer token and, on a 401, renews it once through a shared `refreshAccessToken()`. It logs the user out **only** when the server rejects the refresh token (401/403); network errors, 429 and 5xx keep the session. Requests that bypass axios (multipart `fetch`, SSE) must call `refreshAccessToken()` themselves on a 401 and retry. `src/api/upload.ts` (`uploadMultipart`, `prepareImage`) does this for uploads; use it instead of axios for `FormData`.
- Endpoint paths live in `src/api/endpoints.ts` (including cart, orders, addresses, notifications, profile and wardrobe), and per-domain calls in `src/api/services/*`. Types for orders, addresses, notifications and the style profile are in `src/types/commerce.types.ts`.
- Client state uses Zustand stores in `src/store/`. The cart store isn't persisted and mirrors the server cart; its actions throw user-facing messages. On logout (and forced logout) `resetUserState()` clears the cart, wishlist, notification badge and the React Query cache, so the next account starts clean. Tokens live in `expo-secure-store` through `utils/secureStorage`.
- NativeWind breaks `Pressable` style *functions* (`style={({ pressed }) => ...}`): backgrounds set that way don't render. Use static style arrays.
- Styling is NativeWind (Tailwind) plus theme tokens in `src/theme/` and `src/constants/colors.ts`. i18n uses i18next with `src/localization/en.json` and `hi.json`.
- Feature-specific UI lives in `src/modules/<feature>/components`. Shared UI lives in `src/components/ui`.

### Python services
- **aiMeasurementSystem**: `src/orchestration/measurement_orchestrator.py` takes height plus front, left, and right base64 images. It runs pose (`src/pose`) and segmentation (`src/segmentation`), calibrates pixel-to-cm from height (`src/calibration`), computes per-body-part measurements (`src/measurements/*.py`), then detects body type and recommends a size. Tunable data lives in YAML under `configs/` (`measurements.yaml`, `body_types.yaml`, `size_charts.yaml`, `app.yaml`), not in code. `src/avatar_generation/` maps measurements to SMPL shape params and exports GLB. `src/guidance/` gives live camera-pose guidance for the scan.
- **skinToneAnalysis**: `app/services/analysis_service.py` runs face detection, then BiSeNet face parsing, illumination normalization, feature extraction (LAB/HSV/KMeans), and an XGBoost classifier. Settings are in `app/config/settings.py` (pydantic, `.env`). `training/` and `data_prep/` are offline model-training pipelines and aren't used at runtime. Model weights are not committed.
- **aiVoiceAssistant**: `src/providers/provider_selector.py` picks between Sarvam and local TTS behind `base_provider.py`, with a cache in `src/services/cache_service.py`.
