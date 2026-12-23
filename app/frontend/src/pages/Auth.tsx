import React, { useEffect, useMemo, useState } from 'react';
import { LuEye, LuEyeOff, LuShieldCheck, LuArrowLeft, LuKeyRound, LuCircleAlert, LuCircleCheck, LuBuilding2, LuLock, LuMail } from 'react-icons/lu';
import { api, ApiError, cn, navigate, useLocation } from '../lib/core';
import { acceptSession, app, loadReference } from '../lib/app';
import { Button, Checkbox, Field, Input, Spinner } from '../components/ui';
import { LogoMark } from '../shell/AppShell';
import FieldScene from './FieldScene';

// ------------------------------------------------------------------ layout shared by every sign-in screen
function Brand({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-3.5', className)}>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white shadow-[0_4px_14px_-6px_rgba(18,48,74,.45)]"><LogoMark className="h-10 w-10" /></span>
      <span className="text-[22px] font-semibold tracking-[-0.01em] text-white">FasalVerify <span className="text-[#FFD08F]">AI</span></span>
    </div>
  );
}

function Hero() {
  return (
    <div className="flex h-full flex-col p-10 xl:p-14">
      <Brand />
      <div className="mt-[8vh] max-w-[620px]">
        <h1 className="text-balance text-[clamp(32px,3.3vw,52px)] font-semibold leading-[1.12] tracking-[-0.025em] text-white">Where satellite intelligence meets ground reality.</h1>
        <p className="mt-5 max-w-[480px] text-[17px] leading-[1.6] text-white">Check crop survey records against satellite images. Officers make every final decision.</p>
      </div>
    </div>
  );
}

function AuthLayout({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fv-auth relative min-h-dvh overflow-x-hidden lg:h-dvh lg:overflow-hidden">
      <FieldScene />
      <div className="relative z-10 grid min-h-dvh lg:h-dvh lg:grid-cols-[1.3fr_minmax(440px,1fr)]">
        <div className="hidden lg:block"><Hero /></div>
        <div className="fv-noscroll flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:px-8 lg:h-dvh lg:min-h-0 lg:overflow-y-auto" style={{ justifyContent: 'safe center' }}>
          <Brand className="mb-7 lg:hidden" />
          <div className={cn('fv-auth-card w-full rounded-2xl p-7 sm:p-9', wide ? 'max-w-[480px]' : 'max-w-[430px]', 'shrink-0')}>{children}</div>
        </div>
      </div>
    </div>
  );
}

function AuthTabs({ active }: { active: 'login' | 'signup' }) {
  const allow = app.use((s) => s.allowSignup);
  if (!allow) return null;
  return (
    <div className="mb-7 grid grid-cols-2 rounded-xl bg-bg-2 p-1 hairline" role="tablist">
      {([['login', 'Sign in', '/login'], ['signup', 'Create account', '/signup']] as const).map(([k, l, to]) => (
        <button key={k} role="tab" aria-selected={active === k} onClick={() => active !== k && navigate(to)}
          className={cn('h-9 rounded-lg text-[13px] font-semibold transition-all', active === k ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,.12)] hairline' : 'text-muted hover:text-fg')}>{l}</button>))}
    </div>
  );
}

function Alert({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info'; children: React.ReactNode }) {
  const c = { error: 'border-critical/30 bg-critical/8 text-critical', success: 'border-success/30 bg-success/8 text-success', info: 'border-cyan/30 bg-cyan/8 text-cyan' }[tone];
  const I = tone === 'success' ? LuCircleCheck : LuCircleAlert;
  return <div role="alert" className={cn('flex gap-2 rounded-md border px-3 py-2 text-[12.5px]', c)}><I className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div></div>;
}

async function afterLogin(res: any) {
  await loadReference();
  acceptSession(res);
  navigate('/map', { replace: true });
}

export function LoginPage() {
  const notice = app.use((s) => s.sessionNotice);
  const allowSignup = app.use((s) => s.allowSignup);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [ssoUrl, setSsoUrl] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({});

  // Offer single sign-on only when this deployment has it set up.
  useEffect(() => { api('/auth/sso').then((r) => { if (r?.configured) setSsoUrl(r.authorize_url); }).catch(() => {}); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fe: any = {};
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fe.email = 'Enter a valid email address.';
    if (!password) fe.password = 'Enter your password.';
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true); setErr(null);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password, remember_device: remember } });
      if (r.mfa_required) { setChallenge(r.challenge); setCode(''); } else await afterLogin(r);
    } catch (e: any) {
      const d = e as ApiError;
      setErr(d.code === 'account_locked' ? `${d.message} Try again after ${new Date(d.details?.locked_until).toLocaleTimeString()}.` : d.details?.attempts_remaining ? `${d.message} ${d.details.attempts_remaining} attempt(s) left before a temporary lock.` : d.message);
    } finally { setBusy(false); }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await afterLogin(await api('/auth/mfa/verify', { method: 'POST', body: { challenge, code, remember_device: remember } })); }
    catch (e: any) { setErr(e.message); if ((e as ApiError).code === 'challenge_expired') setChallenge(null); }
    finally { setBusy(false); }
  }

  if (challenge) return (
    <AuthLayout>
      <form onSubmit={verify} className="space-y-5" noValidate>
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo/12 text-indigo-2"><LuShieldCheck className="h-5 w-5" /></div>
        <div><h2 className="text-[22px] font-semibold tracking-[-0.015em]">Two-step verification</h2><p className="mt-1 text-[13px] text-muted">Enter the 6-digit code from your authenticator app for <span className="text-fg-2">{email}</span>.</p></div>
        {err && <Alert>{err}</Alert>}
        <Field label="Verification code"><Input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="h-11 text-center font-mono text-[20px] tracking-[.5em]" placeholder="••••••" /></Field>
        <Checkbox checked={remember} onChange={setRemember} label={<span className="text-[12.5px] text-fg-2">Trust this device for 30 days</span>} />
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>Verify and sign in</Button>
        <button type="button" onClick={() => { setChallenge(null); setErr(null); }} className="flex items-center gap-1 text-[12.5px] text-muted hover:text-fg"><LuArrowLeft className="h-3.5 w-3.5" />Use a different account</button>
      </form>
    </AuthLayout>
  );

  return (
    <AuthLayout>
      <AuthTabs active="login" />
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div><h2 className="text-[24px] font-semibold tracking-[-0.02em]">Sign in</h2><p className="mt-1.5 text-[14px] text-muted">Use your FasalVerify AI account.</p></div>
        {notice && <Alert tone="info">{notice}</Alert>}
        {err && <Alert>{err}</Alert>}
        <Field label="Email" htmlFor="email" error={fieldErr.email}><Input id="email" type="email" autoComplete="username" autoFocus value={email} invalid={!!fieldErr.email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="h-11" /></Field>
        <Field label={<span className="flex justify-between"><span>Password</span><button type="button" onClick={() => navigate('/forgot-password')} className="font-normal text-cyan hover:underline">Forgot password?</button></span>} htmlFor="password" error={fieldErr.password}>
          <div className="relative"><Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} invalid={!!fieldErr.password} onChange={(e) => setPassword(e.target.value)} className="h-11 pr-10" />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-2.5 rounded p-1 text-muted hover:text-fg" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}</button></div>
        </Field>
        <Checkbox checked={remember} onChange={setRemember} label={<span className="text-[12.5px] text-fg-2">Remember this device for 30 days</span>} />
        <Button type="submit" variant="primary" size="lg" className="h-11 w-full text-[14px]" loading={busy}>Sign in</Button>
        {ssoUrl && <>
          <div className="flex items-center gap-3 text-[12px] text-muted"><div className="h-px flex-1 bg-line" />or<div className="h-px flex-1 bg-line" /></div>
          <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => { location.href = ssoUrl; }}><LuBuilding2 className="h-4 w-4" />Continue with institutional SSO</Button>
        </>}
        {allowSignup && <p className="text-center text-[12.5px] text-muted">New to FasalVerify AI? <button type="button" onClick={() => navigate('/signup')} className="font-semibold text-indigo hover:underline">Create an account</button></p>}
      </form>
    </AuthLayout>
  );
}

export function ForgotPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [err, setErr] = useState('');
  return (
    <AuthLayout>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { setDone(await api('/auth/password/forgot', { method: 'POST', body: { email } })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }}>
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan/12 text-cyan"><LuKeyRound className="h-5 w-5" /></div>
        <div><h2 className="text-[22px] font-semibold">Reset your password</h2><p className="mt-1 text-[13px] text-muted">We'll issue a single-use reset link valid for 30 minutes.</p></div>
        {err && <Alert>{err}</Alert>}
        {done ? <>
          <Alert tone="success">{done.message}</Alert>
          {done.delivery === 'email_not_configured' && <Alert tone="info">Email delivery is not configured on this deployment, so no email was sent. {done.dev_reset_link ? <>Development link: <a className="break-all underline" href={done.dev_reset_link}>open reset page</a></> : 'Contact your administrator.'}</Alert>}
        </> : <>
          <Field label="Email"><Input type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} className="h-10" /></Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}><LuMail className="h-4 w-4" />Send reset link</Button>
        </>}
        <button type="button" onClick={() => navigate('/login')} className="flex items-center gap-1 text-[12.5px] text-muted hover:text-fg"><LuArrowLeft className="h-3.5 w-3.5" />Back to sign in</button>
      </form>
    </AuthLayout>
  );
}

function PasswordRules({ pw }: { pw: string }) {
  const rules = [['12+ chars', pw.length >= 12, '12 or more characters'], ['A–Z', /[A-Z]/.test(pw), 'an upper-case letter'], ['a–z', /[a-z]/.test(pw), 'a lower-case letter'], ['0–9', /\d/.test(pw), 'a number'], ['Symbol', /[^A-Za-z0-9]/.test(pw), 'a symbol']] as const;
  return (
    <ul className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]" aria-label="Password requirements">
      {rules.map(([l, ok, full]) => (
        <li key={l} title={`Needs ${full}`} className={cn('flex items-center gap-1 whitespace-nowrap', ok ? 'text-success' : 'text-muted')}>
          {ok ? <LuCircleCheck className="h-3.5 w-3.5" /> : <span className="h-3 w-3 rounded-full border border-line-strong" />}{l}
        </li>))}
    </ul>
  );
}
const strong = (pw: string) => pw.length >= 12 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);

export function ResetPage() {
  const { query } = useLocation();
  const token = query.get('token') || '';
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState(false);
  return (
    <AuthLayout>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api('/auth/password/reset', { method: 'POST', body: { token, password: pw } }); setOk(true); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }}>
        <div><h2 className="text-[22px] font-semibold">Choose a new password</h2><p className="mt-1 text-[13px] text-muted">All other sessions will be signed out.</p></div>
        {!token && <Alert>This reset link is missing its token. Request a new link.</Alert>}
        {err && <Alert>{err}</Alert>}
        {ok ? <><Alert tone="success">Password updated. You can now sign in.</Alert><Button variant="primary" className="w-full" size="lg" onClick={() => navigate('/login')}>Go to sign in</Button></> : <>
          <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-10" /></Field>
          <PasswordRules pw={pw} />
          <Field label="Confirm password" error={pw2 && pw2 !== pw ? 'Passwords do not match.' : undefined}><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-10" /></Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={!token || !strong(pw) || pw !== pw2}>Update password</Button>
        </>}
      </form>
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const { query } = useLocation();
  const token = query.get('token') || '';
  const [info, setInfo] = useState<any>(null); const [err, setErr] = useState('');
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/auth/invitations/${encodeURIComponent(token)}`).then(setInfo).catch((e) => setErr(e.message)); }, [token]);
  return (
    <AuthLayout>
      <div className="space-y-5">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo/12 text-indigo-2"><LuLock className="h-5 w-5" /></div>
        <div><h2 className="text-[22px] font-semibold">Activate your account</h2><p className="mt-1 text-[13px] text-muted">You have been invited to FasalVerify AI.</p></div>
        {err && <Alert>{err}</Alert>}
        {!info && !err && <Spinner />}
        {info && <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await afterLogin(await api('/auth/invitations/accept', { method: 'POST', body: { token, password: pw } })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }}>
          <div className="rounded-md bg-surface p-3 text-[12.5px] hairline"><div className="font-medium">{info.full_name}</div><div className="text-muted">{info.email}</div><div className="mt-1 text-muted">{info.org} · {info.roles.join(', ')}</div></div>
          <Field label="Create a password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-10" /></Field>
          <PasswordRules pw={pw} />
          <Field label="Confirm password" error={pw2 && pw2 !== pw ? 'Passwords do not match.' : undefined}><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-10" /></Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={!strong(pw) || pw !== pw2}>Activate and continue</Button>
        </form>}
      </div>
    </AuthLayout>
  );
}

export function SignupPage() {
  const allow = app.use((s) => s.allowSignup);
  const [f, setF] = useState({ full_name: '', email: '', organisation: '', password: '', confirm: '' });
  const [terms, setTerms] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (f.full_name.trim().length < 2) v.full_name = 'Enter your full name.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(f.email.trim())) v.email = 'Enter a valid email address.';
    if (!strong(f.password)) v.password = 'Choose a stronger password (see the rules below).';
    if (f.confirm !== f.password) v.confirm = 'Passwords do not match.';
    if (!terms) v.accept_terms = 'Please accept to continue.';
    setFe(v); if (Object.keys(v).length) return;
    setBusy(true); setErr(null);
    try {
      const r = await api('/auth/signup', { method: 'POST', body: { full_name: f.full_name.trim(), email: f.email.trim(), organisation: f.organisation.trim() || undefined, password: f.password, accept_terms: terms } });
      await afterLogin(r);
    } catch (e: any) {
      const d = e as ApiError;
      if (Array.isArray(d.details)) setFe(Object.fromEntries(d.details.map((x: any) => [x.field, x.message])));
      setErr(d.message);
    } finally { setBusy(false); }
  }

  if (!allow) return (
    <AuthLayout>
      <div className="space-y-5">
        <div><h2 className="text-[24px] font-semibold tracking-[-0.02em]">Sign-up is closed</h2><p className="mt-1 text-[13px] text-muted">This deployment only accepts accounts created by an administrator. Ask your department for an invitation.</p></div>
        <Button variant="primary" size="lg" className="w-full" onClick={() => navigate('/login')}>Back to sign in</Button>
      </div>
    </AuthLayout>
  );

  return (
    <AuthLayout wide>
      <AuthTabs active="signup" />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div><h2 className="text-[24px] font-semibold tracking-[-0.02em]">Create your account</h2><p className="mt-1 text-[13px] text-muted">Any email address works, including Gmail or Outlook.</p></div>
        {err && <Alert>{err}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={fe.full_name}><Input autoFocus autoComplete="name" value={f.full_name} invalid={!!fe.full_name} onChange={set('full_name')} placeholder="Sanika Satpute" className="h-11" /></Field>
          <Field label="Organisation (optional)"><Input autoComplete="organization" value={f.organisation} onChange={set('organisation')} placeholder="e.g. KVK Amravati" className="h-11" /></Field>
        </div>
        <Field label="Email" error={fe.email}><Input type="email" autoComplete="email" value={f.email} invalid={!!fe.email} onChange={set('email')} placeholder="you@example.com" className="h-11" /></Field>
        <Field label="Password" error={fe.password}>
          <div className="relative"><Input type={show ? 'text' : 'password'} autoComplete="new-password" value={f.password} invalid={!!fe.password} onChange={set('password')} className="h-11 pr-10" />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-2.5 rounded p-1 text-muted hover:text-fg" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}</button></div>
        </Field>
        <PasswordRules pw={f.password} />
        <Field label="Confirm password" error={fe.confirm || (f.confirm && f.confirm !== f.password ? 'Passwords do not match.' : undefined)}><Input type={show ? 'text' : 'password'} autoComplete="new-password" value={f.confirm} onChange={set('confirm')} className="h-11" /></Field>
        <div>
          <Checkbox checked={terms} onChange={setTerms} label={<span className="text-[12.5px] text-fg-2">I understand this account starts with <b>read-only access</b>, and that my activity is recorded in the audit trail.</span>} />
          {fe.accept_terms && <p className="mt-1 text-[12px] text-critical">{fe.accept_terms}</p>}
        </div>
        <Button type="submit" variant="primary" size="lg" className="h-11 w-full text-[14px]" loading={busy}>Create account</Button>
        <p className="text-center text-[12.5px] text-muted">Already have an account? <button type="button" onClick={() => navigate('/login')} className="font-semibold text-indigo hover:underline">Sign in</button></p>
        
      </form>
    </AuthLayout>
  );
}
