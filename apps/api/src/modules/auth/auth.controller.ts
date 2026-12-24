import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  GoogleExchangeCodeSchema,
  GoogleIdTokenLoginSchema,
  LoginRequestSchema,
  MailOtpLoginSchema,
  MailOtpRequestSchema,
  PasskeyLoginOptionsSchema,
  PasskeyLoginVerifySchema,
  PasskeyRegisterVerifySchema,
  RefreshTokenRequestSchema,
  RegisterRequestSchema,
  ResetPasswordRequestSchema,
  TotpCodeSchema,
  VerifyEmailRequestSchema,
} from '@visionx/shared';
import { Request, Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser, RequestUser } from './auth.decorators';
import { JwtAuthGuard } from './auth.guards';
import { AuthService } from './auth.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private extractMeta(req: Request) {
    return {
      ipAddress: req.ip ?? req.socket?.remoteAddress,
      userAgent: req.headers['user-agent'],
    };
  }

  @Post('register')
  @ApiOperation({ summary: 'Register a new simulated trading account' })
  register(
    @Body(new ZodValidationPipe(RegisterRequestSchema))
    body: { email: string; username: string; password: string },
    @Req() req: Request,
  ) {
    return this.authService.register(body, this.extractMeta(req));
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate with email/username, password, and optional 2FA code' })
  login(
    @Body(new ZodValidationPipe(LoginRequestSchema))
    body: { emailOrUsername: string; password: string; totpCode?: string },
    @Req() req: Request,
  ) {
    return this.authService.login(body, this.extractMeta(req));
  }

  @Post('demo-login')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign into dedicated paper-trading demo account with pre-funded simulated balances' })
  demoLogin(@Req() req: Request) {
    return this.authService.demoLogin(this.extractMeta(req));
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
  refresh(
    @Body(new ZodValidationPipe(RefreshTokenRequestSchema)) body: { refreshToken: string },
    @Req() req: Request,
  ) {
    return this.authService.refresh(body.refreshToken, this.extractMeta(req));
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke current session' })
  logout(@CurrentUser() user: RequestUser) {
    return this.authService.logout(user.userId, user.sessionId);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify email with verification token or 6-digit mail OTP' })
  verifyEmail(
    @Body(new ZodValidationPipe(VerifyEmailRequestSchema)) body: { token: string },
    @Req() req: Request,
  ) {
    // Allow optional authenticated userId if verifying via 6-digit user-scoped OTP
    const userId = (req as Request & { user?: { userId?: string } }).user?.userId;
    return this.authService.verifyEmail(body.token, userId);
  }

  @Post('verify-email/code')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify authenticated user email via 6-digit mail OTP code' })
  verifyEmailWithCode(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(TotpCodeSchema)) body: { code: string },
  ) {
    return this.authService.verifyEmail(body.code, user.userId);
  }

  @Post('mail-otp/request')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request a 6-digit Mail OTP sign-in verification code' })
  requestMailOtp(@Body(new ZodValidationPipe(MailOtpRequestSchema)) body: { emailOrUsername: string }) {
    return this.authService.requestMailOtp(body.emailOrUsername);
  }

  @Post('mail-otp/login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in using 6-digit Mail OTP (plus Authenticator TOTP if enabled)' })
  loginWithMailOtp(
    @Body(new ZodValidationPipe(MailOtpLoginSchema))
    body: { emailOrUsername: string; code: string; totpCode?: string },
    @Req() req: Request,
  ) {
    return this.authService.loginWithMailOtp(body, this.extractMeta(req));
  }

  @Get('passkeys')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List enrolled WebAuthn Passkeys for the current account' })
  listPasskeys(@CurrentUser() user: RequestUser) {
    return this.authService.listPasskeys(user.userId);
  }

  @Post('passkeys/register/options')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate WebAuthn Passkey registration options' })
  passkeyRegisterOptions(@CurrentUser() user: RequestUser, @Req() req: Request) {
    return this.authService.getPasskeyRegistrationOptions(
      user.userId,
      req.headers.origin,
    );
  }

  @Post('passkeys/register/verify')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify WebAuthn attestation and save Passkey credential' })
  passkeyRegisterVerify(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(PasskeyRegisterVerifySchema))
    body: {
      label?: string;
      credentialId: string;
      rawId: string;
      attestationObject: string;
      clientDataJSON: string;
      transports?: string[];
    },
  ) {
    return this.authService.verifyPasskeyRegistration(user.userId, body);
  }

  @Delete('passkeys/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove an enrolled Passkey from this account' })
  deletePasskey(@CurrentUser() user: RequestUser, @Param('id') passkeyId: string) {
    return this.authService.deletePasskey(user.userId, passkeyId);
  }

  @Post('passkeys/login/options')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate WebAuthn Passkey login assertion options' })
  passkeyLoginOptions(
    @Body(new ZodValidationPipe(PasskeyLoginOptionsSchema))
    body: { emailOrUsername?: string },
    @Req() req: Request,
  ) {
    return this.authService.getPasskeyLoginOptions(
      body.emailOrUsername,
      req.headers.origin,
    );
  }

  @Post('passkeys/login/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify WebAuthn Passkey assertion signature and start session' })
  passkeyLoginVerify(
    @Body(new ZodValidationPipe(PasskeyLoginVerifySchema))
    body: {
      challengeToken: string;
      credentialId: string;
      rawId: string;
      authenticatorData: string;
      clientDataJSON: string;
      signature: string;
      userHandle?: string | null;
    },
    @Req() req: Request,
  ) {
    return this.authService.verifyPasskeyLogin(body, this.extractMeta(req));
  }

  @Post('request-verification')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request a fresh email verification token' })
  requestVerification(@CurrentUser() user: RequestUser) {
    return this.authService.requestEmailVerification(user.userId);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password recovery token' })
  forgotPassword(@Body(new ZodValidationPipe(ForgotPasswordRequestSchema)) body: { email: string }) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password with 6-digit Gmail OTP or recovery token' })
  resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordRequestSchema))
    body: { email?: string; token: string; newPassword: string },
  ) {
    return this.authService.resetPassword(body.token, body.newPassword, body.email);
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change password for authenticated user' })
  changePassword(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(ChangePasswordRequestSchema))
    body: { currentPassword: string; newPassword: string },
  ) {
    return this.authService.changePassword(user.userId, body.currentPassword, body.newPassword);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate TOTP 2FA secret and QR code' })
  setupTotp(@CurrentUser() user: RequestUser) {
    return this.authService.setupTotp(user.userId);
  }

  @Post('2fa/enable')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify TOTP code and enable 2FA' })
  enableTotp(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(TotpCodeSchema)) body: { code: string },
  ) {
    return this.authService.enableTotp(user.userId, body.code);
  }

  @Get('google/config')
  @ApiOperation({ summary: 'Check whether Google OAuth and Gmail SMTP are configured' })
  googleConfig() {
    return this.authService.getGoogleOAuthConfig();
  }

  @Get('google')
  @ApiOperation({ summary: 'Redirect user to Google OAuth 2.0 sign-in consent screen' })
  async googleLogin(
    @Query('redirectOrigin') redirectOrigin: string | undefined,
    @Res() res: Response,
  ) {
    const authUrl = await this.authService.buildGoogleAuthorizeUrl(redirectOrigin);
    res.redirect(302, authUrl);
  }

  @Get('google/callback')
  @ApiOperation({ summary: 'Handle Google OAuth 2.0 callback and redirect with one-time handoff code' })
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ) {
    const { redirectUrl } = await this.authService.handleGoogleCallback({ code, state, error });
    res.redirect(302, redirectUrl);
  }

  @Post('google/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange one-time Google OAuth handoff code for session tokens' })
  googleExchange(
    @Body(new ZodValidationPipe(GoogleExchangeCodeSchema))
    body: { code: string; totpCode?: string },
    @Req() req: Request,
  ) {
    return this.authService.exchangeGoogleCode(body, this.extractMeta(req));
  }

  @Post('google/id-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify Google Identity Services (GIS) ID token JWT and start session' })
  googleIdTokenLogin(
    @Body(new ZodValidationPipe(GoogleIdTokenLoginSchema))
    body: { credential: string; totpCode?: string },
    @Req() req: Request,
  ) {
    return this.authService.loginWithGoogleIdToken(body, this.extractMeta(req));
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify TOTP code and disable 2FA' })
  disableTotp(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(TotpCodeSchema)) body: { code: string },
  ) {
    return this.authService.disableTotp(user.userId, body.code);
  }
}
