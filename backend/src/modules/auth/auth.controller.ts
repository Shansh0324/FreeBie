import { Request, Response } from 'express';
import { authService } from './auth.service';
import { ApiResponse } from '../../utils/ApiResponse';
import { asyncHandler } from '../../utils/asyncHandler';
import { ISessionInfo, IAuthenticatedRequest } from './auth.types';

/**
 * Parses client IP, User-Agent, and formats device details securely.
 */
const getSessionInfo = (req: Request): ISessionInfo => {
  const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
  const userAgent = req.headers['user-agent'] || 'Unknown Agent';

  // Parse simple human readable device description from standard user agent string
  let deviceInfo = 'Desktop/Web';
  if (/mobile/i.test(userAgent)) deviceInfo = 'Mobile Device';
  else if (/tablet/i.test(userAgent)) deviceInfo = 'Tablet';
  else if (/postman/i.test(userAgent)) deviceInfo = 'Postman API Client';

  return {
    ipAddress,
    userAgent,
    deviceInfo,
  };
};

export class AuthController {
  signup = asyncHandler(async (req: Request, res: Response) => {
    const { name, email, password } = req.body;
    const message = await authService.signup(name, email, password);

    res.status(201).json(new ApiResponse(201, null, message));
  });

  verifyEmail = asyncHandler(async (req: Request, res: Response) => {
    const { email, otp } = req.body;
    const sessionInfo = getSessionInfo(req);
    const data = await authService.verifyEmail(email, otp, sessionInfo);

    res.status(200).json(new ApiResponse(200, data, 'Email verified successfully.'));
  });

  resendOtp = asyncHandler(async (req: Request, res: Response) => {
    const { email } = req.body;
    const message = await authService.resendOtp(email);

    res.status(200).json(new ApiResponse(200, null, message));
  });

  login = asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;
    const sessionInfo = getSessionInfo(req);

    const data = await authService.login(email, password, sessionInfo);

    res.status(200).json(new ApiResponse(200, data, 'Logged in successfully.'));
  });

  refresh = asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    const sessionInfo = getSessionInfo(req);

    const tokens = await authService.refreshToken(refreshToken, sessionInfo);

    res.status(200).json(new ApiResponse(200, tokens, 'Tokens refreshed successfully.'));
  });

  logout = asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    const message = await authService.logout(refreshToken);

    res.status(200).json(new ApiResponse(200, null, message));
  });

  logoutAll = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const userId = req.userId!;
    const message = await authService.logoutAll(userId);

    res.status(200).json(new ApiResponse(200, null, message));
  });

  forgotPassword = asyncHandler(async (req: Request, res: Response) => {
    const { email } = req.body;
    const message = await authService.forgotPassword(email);

    res.status(200).json(new ApiResponse(200, null, message));
  });

  verifyForgotPasswordOtp = asyncHandler(async (req: Request, res: Response) => {
    const { email, otp } = req.body;
    const resetToken = await authService.verifyForgotPasswordOtp(email, otp);

    res.status(200).json(new ApiResponse(200, { resetToken }, 'OTP verified. Reset token generated.'));
  });

  resetPassword = asyncHandler(async (req: Request, res: Response) => {
    const { resetToken, password } = req.body;
    const message = await authService.resetPassword(resetToken, password);

    res.status(200).json(new ApiResponse(200, null, message));
  });

  googleLogin = asyncHandler(async (req: Request, res: Response) => {
    const { idToken } = req.body;
    const sessionInfo = getSessionInfo(req);

    const data = await authService.googleLogin(idToken, sessionInfo);

    res.status(200).json(new ApiResponse(200, data, 'Logged in with Google successfully.'));
  });

  facebookLogin = asyncHandler(async (req: Request, res: Response) => {
    const { accessToken } = req.body;
    const sessionInfo = getSessionInfo(req);

    const data = await authService.facebookLogin(accessToken, sessionInfo);

    res.status(200).json(new ApiResponse(200, data, 'Logged in with Facebook successfully.'));
  });

  getOAuthConfig = asyncHandler(async (_req: Request, res: Response) => {
    const data = authService.getOAuthConfig();
    res.status(200).json(new ApiResponse(200, data, 'OAuth configuration retrieved successfully.'));
  });

  /**
   * OAuth redirect landing page. Sends the browser back into the app with the OAuth result.
   * Only app deep links (freebie://, exp://, exps://) are accepted as return targets.
   */
  proxyCallback = (_req: Request, res: Response) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    res.send(`<!DOCTYPE html>
<html>
<head>
  <title>Return to FreeBie</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #f8f9fa; color: #222; text-align: center; padding: 20px; }
    .container { max-width: 400px; }
    .button { display: inline-block; margin-top: 20px; padding: 14px 28px; background: #111; color: #fff; text-decoration: none; border-radius: 28px; font-weight: 600; font-size: 17px; }
  </style>
</head>
<body>
  <div class="container">
    <h2 id="title">Signed in</h2>
    <p id="message">Tap the button below to return to the FreeBie app.</p>
    <a id="returnBtn" class="button" href="#">Open FreeBie</a>
  </div>
  <script>
    (function () {
      var ALLOWED = /^(freebie|exps?):\/\//i;
      function fail() {
        document.getElementById('title').textContent = 'Sign-in could not be completed';
        document.getElementById('message').textContent = 'Please go back to the app and try again.';
        document.getElementById('returnBtn').style.display = 'none';
      }
      try {
        var params = new URLSearchParams(window.location.search);
        var stateStr = params.get('state');
        if (!stateStr && window.location.hash) {
          stateStr = new URLSearchParams(window.location.hash.substring(1)).get('state');
        }
        if (!stateStr) return fail();

        var state;
        try { state = JSON.parse(stateStr); } catch (e) { state = JSON.parse(decodeURIComponent(stateStr)); }
        var deepLink = state && typeof state.deepLink === 'string' ? state.deepLink : '';
        if (!ALLOWED.test(deepLink)) return fail();

        var returnUrl = deepLink.replace(/\/$/, '') + '/' + (window.location.hash || window.location.search);
        var btn = document.getElementById('returnBtn');
        btn.href = returnUrl;
        btn.addEventListener('click', function () { window.location.href = returnUrl; });
      } catch (e) {
        fail();
      }
    })();
  </script>
</body>
</html>`);
  };
}

export const authController = new AuthController();
export default authController;
