import React, { useState } from 'react';
import { findStudentByEmail } from '../../data/registerStore';
import { setHolderEmail } from '../../data/issuedStore';
import { Button, Input, Icon, Alert, Card } from '../../components/ui';
import { DDVSLogo, PrototypeHomeButton } from '../../components/layouts';

type LoginState = 'idle' | 'loading' | 'mfa' | 'error' | 'connection-error' | 'password-change' | 'terms';

export function InstitutionLoginPage({ navigate }: { navigate: (p: string) => void }) {
  const [email, setEmail] = useState('admin@kli.example.test');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<LoginState>('idle');
  const [mfaCode, setMfaCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleSignIn = () => {
    if (!password) {
      setState('error');
      return;
    }
    setState('loading');
    setTimeout(() => setState('terms'), 800);
  };

  const handleMfaVerify = () => {
    setState('loading');
    setTimeout(() => setState('terms'), 1000);
  };

  const handlePasswordChange = () => {
    setState('loading');
    setTimeout(() => navigate('inst-overview'), 1000);
  };

  const handleAcceptTerms = () => {
    setState('loading');
    setTimeout(() => navigate('inst-overview'), 800);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center px-6 py-10">
      <PrototypeHomeButton navigate={navigate} />
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8"><DDVSLogo /></div>
        <Card className="p-6">

          {state !== 'mfa' && state !== 'password-change' && state !== 'terms' && (
            <>
              <h1 className="text-xl font-bold text-[#082F4D] mb-1">Institution Sign In</h1>
              <p className="text-sm text-[#6B7A8D] mb-6">Access your institution's credential workspace.</p>

              {state === 'error' && (
                <Alert type="error" message={`Incorrect credentials. Please check your password and try again. Your email has been preserved. (${email})`} />
              )}
              {state === 'connection-error' && (
                <div className="mb-4">
                  <Alert type="warning" message="We could not check your session. Please check your connection and try again." />
                  <button onClick={() => setState('idle')} className="mt-2 text-sm text-[#0A5FA3] font-semibold hover:underline">Retry →</button>
                </div>
              )}

              <div className="space-y-4 mt-4">
                <Input label="Email address" type="email" value={email} onChange={setEmail} placeholder="admin@institution.rw" required icon="mail" />
                <Input label="Password" type="password" value={password} onChange={setPassword} placeholder="Your password" required />
              </div>

              <div className="flex items-center justify-end mt-2 mb-4">
                <button onClick={() => navigate('forgot-password')} className="text-xs text-[#0A5FA3] hover:underline">Forgot password?</button>
              </div>

              <Button onClick={handleSignIn} loading={state === 'loading'} disabled={state === 'loading'} className="w-full" size="lg">
                {state === 'loading' ? 'Signing in…' : 'Sign In'}
              </Button>

              <div className="mt-4 pt-4 border-t border-[#D7DEE7] text-center">
                <p className="text-xs text-[#9BA8B5]">Platform administrator?</p>
                <button onClick={() => navigate('admin-login')} className="text-sm text-[#0A5FA3] font-semibold hover:underline mt-0.5">Go to Admin Portal →</button>
              </div>
            </>
          )}

          {/* MFA */}
          {state === 'mfa' && (
            <>
              <div className="w-12 h-12 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center mb-4">
                <Icon name="shield" size={22} />
              </div>
              <h1 className="text-xl font-bold text-[#082F4D] mb-1">Two-factor verification</h1>
              <p className="text-sm text-[#6B7A8D] mb-6">Enter the 6-digit code from your authenticator app.</p>
              <div className="space-y-4">
                <Input label="Authenticator code" value={mfaCode} onChange={setMfaCode} placeholder="000000" hint="Or enter a recovery code" />
                <Button onClick={handleMfaVerify} className="w-full" loading={state === 'loading'}>Verify & Sign In</Button>
                <button onClick={() => setState('idle')} className="w-full text-sm text-[#6B7A8D] hover:text-[#0C1B2A]">← Back to sign in</button>
              </div>
            </>
          )}

          {/* Password change */}
          {state === 'password-change' && (
            <>
              <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
                <Icon name="key" size={22} />
              </div>
              <h1 className="text-xl font-bold text-[#082F4D] mb-1">Password change required</h1>
              <p className="text-sm text-[#6B7A8D] mb-6">An administrator has reset your password. You must set a new password before continuing.</p>
              <div className="space-y-4">
                <Input label="Temporary password" type="password" value={password} onChange={setPassword} />
                <Input label="New password" type="password" value={newPassword} onChange={setNewPassword}
                  hint="Minimum 10 characters, including uppercase, lowercase, numbers and symbols." />
                <Input label="Confirm new password" type="password" value={confirmPassword} onChange={setConfirmPassword} />
                <Button onClick={handlePasswordChange} className="w-full" loading={state === 'loading'}>Set new password & continue</Button>
              </div>
            </>
          )}

          {/* Terms acceptance */}
          {state === 'terms' && (
            <>
              <div className="w-12 h-12 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center mb-4">
                <Icon name="document" size={22} />
              </div>
              <h1 className="text-xl font-bold text-[#082F4D] mb-1">Review Terms of Service</h1>
              <p className="text-sm text-[#6B7A8D] mb-4">Before accessing your workspace, please review and accept the updated Terms of Service.</p>
              <div className="border border-[#D7DEE7] rounded-lg p-4 h-32 overflow-y-auto text-xs text-[#6B7A8D] mb-4 bg-[#F4F6F8]">
                <p className="font-bold text-[#082F4D] mb-2">DDVS Terms of Service — Updated September 2026</p>
                <p>By using DDVS, you agree that all credentials issued through your institution account will be accurate and authorized. You agree not to issue credentials on behalf of individuals without proper verification. The platform may audit issuance activity. Misuse may result in suspension. Full terms available on request.</p>
              </div>
              <label className="flex items-start gap-2 cursor-pointer mb-4">
                <input type="checkbox" className="mt-0.5" />
                <span className="text-sm text-[#6B7A8D]">I have read and accept the Terms of Service on behalf of my institution.</span>
              </label>
              <Button onClick={handleAcceptTerms} className="w-full" loading={state === 'loading'}>Accept & Enter Workspace</Button>
            </>
          )}
        </Card>
        <div className="text-center mt-4">
          <p className="text-xs text-[#9BA8B5]">Not an institution yet?</p>
          <button onClick={() => navigate('register-institution')} className="text-sm text-[#0A5FA3] font-semibold hover:underline mt-1">Apply to register →</button>
        </div>
      </div>
    </div>
  );
}

export function AdminLoginPage({ navigate }: { navigate: (p: string) => void }) {
  const [email, setEmail] = useState('admin@ddvs.example.test');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const handleSignIn = () => {
    if (!password) {
      setError(true);
      return;
    }
    setLoading(true);
    setError(false);
    setTimeout(() => navigate('admin-overview'), 800);
  };

  return (
    <div className="min-h-screen bg-[#082F4D] flex items-center justify-center px-6">
      <PrototypeHomeButton navigate={navigate} light />
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <DDVSLogo white />
          <div className="mt-4 inline-block px-3 py-1 bg-white/10 rounded text-white/70 text-xs font-semibold">
            Platform Administration
          </div>
        </div>

        <Card className="p-6">
          <h1 className="text-lg font-bold text-[#082F4D] mb-1">Administrator Sign In</h1>
          <p className="text-xs text-[#6B7A8D] mb-5">Access is restricted to authorized platform administrators only.</p>

          {error && <Alert type="error" message="Incorrect credentials. Please verify your email and password." />}

          <div className="space-y-4 mt-3">
            <Input label="Email address" type="email" value={email} onChange={setEmail} icon="mail" required />
            <Input label="Password" type="password" value={password} onChange={setPassword} required />
          </div>

          <div className="flex justify-end mt-2 mb-4">
            <button onClick={() => navigate('forgot-password')} className="text-xs text-[#0A5FA3] hover:underline">Forgot password?</button>
          </div>

          <Button onClick={handleSignIn} loading={loading} className="w-full" size="lg">
            {loading ? 'Verifying…' : 'Sign In to Admin Portal'}
          </Button>

          <div className="mt-4 pt-4 border-t border-[#D7DEE7] text-center">
            <button onClick={() => navigate('institution-login')} className="text-sm text-[#6B7A8D] hover:text-[#0A5FA3]">Institution login →</button>
          </div>
        </Card>

        <p className="text-center text-xs text-white/30 mt-4">Digital Document Verification System (DDVS)</p>
      </div>
    </div>
  );
}

export function HolderLoginPage({ navigate }: { navigate: (p: string) => void }) {
  const [email, setEmail] = useState('aline.mukamana@example.test');
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSendCode = () => {
    if (!findStudentByEmail(email)) {
      setError('This email is not on the student register. The holder must already be registered.');
      return;
    }
    setError('');
    setLoading(true);
    setTimeout(() => { setCodeStep(true); setLoading(false); setResendCooldown(60); }, 1000);
  };

  const handleVerifyCode = () => {
    setLoading(true);
    setTimeout(() => {
      if (code === '000000' || code.length !== 6) { setError('Incorrect or expired code. Please try again.'); setLoading(false); }
      else {
        setHolderEmail(email);
        navigate('holder-documents');
      }
    }, 1000);
  };

  React.useEffect(() => {
    if (resendCooldown > 0) { const t = setTimeout(() => setResendCooldown(c => c - 1), 1000); return () => clearTimeout(t); }
  }, [resendCooldown]);

  return (
    <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center px-6">
      <PrototypeHomeButton navigate={navigate} />
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <DDVSLogo />
        </div>

        <Card className="p-6">
          {!codeStep ? (
            <>
              <div className="w-12 h-12 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center mb-4">
                <Icon name="document-check" size={22} />
              </div>
              <h1 className="text-lg font-bold text-[#082F4D] mb-1">View your documents</h1>
              <p className="text-sm text-[#6B7A8D] mb-5">Enter the email address already stored on the student register.</p>
              {error && <Alert type="error" message={error} />}
              <Input label="Email address" type="email" value={email} onChange={value => { setEmail(value); setError(''); }} icon="mail" required />
              <Button onClick={handleSendCode} loading={loading} className="w-full mt-4" size="lg">Send verification code</Button>
            </>
          ) : (
            <>
              <div className="w-12 h-12 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center mb-4">
                <Icon name="mail" size={22} />
              </div>
              <h1 className="text-lg font-bold text-[#082F4D] mb-1">Enter your code</h1>
              <p className="text-sm text-[#6B7A8D] mb-5">A 6-digit code was sent to <strong>{email}</strong>. It expires in 10 minutes.</p>

              {error && <Alert type="error" message={error} />}

              <div className="mt-3 space-y-3">
                <Input
                  label="Verification code"
                  value={code}
                  onChange={v => { setCode(v); setError(''); }}
                  placeholder="123456"
                />
                <Button onClick={handleVerifyCode} loading={loading} className="w-full" size="lg">Verify & Sign In</Button>
                <div className="flex items-center justify-between text-sm">
                  <button onClick={() => { setCodeStep(false); setCode(''); setError(''); }} className="text-[#6B7A8D] hover:text-[#0C1B2A]">
                    ← Change email
                  </button>
                  {resendCooldown > 0 ? (
                    <span className="text-[#9BA8B5]">Resend in {resendCooldown}s</span>
                  ) : (
                    <button onClick={handleSendCode} className="text-[#0A5FA3] font-semibold hover:underline">Resend code</button>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>

        <p className="text-center text-xs text-[#9BA8B5] mt-4">
          Institution staff? <button onClick={() => navigate('institution-login')} className="text-[#0A5FA3] hover:underline">Sign in here</button>
        </p>
      </div>
    </div>
  );
}
