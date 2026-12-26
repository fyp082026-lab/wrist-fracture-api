import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * App.tsx — decides which screen of the admin website is shown.
 *
 * FLOW: Supabase session -> api.me() asks the server "is this an admin?" ->
 *   no session        -> <Login />
 *   reset-link opened -> <SetNewPassword />
 *   admin confirmed   -> <Dashboard />, which shows Users / Scans / AI model pages
 *   not an admin      -> signed out, back to <Login /> with a message
 */
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, supabase } from './api';
import { Users } from './dashboard_pages/Users';
import { Scans } from './dashboard_pages/Scans';
import { AiModel } from './dashboard_pages/AiModel';
import { MODELS, MODEL_ORDER } from './models';
import { useScanChanges } from './liveUpdates';
import brandMark from './assets/brand-mark.jpg';
/** Root component, mounted by main.tsx. Holds the session and the admin-check state
 * and passes them down to the screen it chooses. */
export function App() {
    const [session, setSession] = useState(undefined);
    const [adminState, setAdminState] = useState('checking');
    const [serverDetail, setServerDetail] = useState('');
    // Opened from a password-reset email: ask for a new password before anything else.
    const [recovery, setRecovery] = useState(() => new URLSearchParams(location.search).has('reset') || location.hash.includes('type=recovery'));
    // Read the saved session once, then keep `session` in step with every sign-in / sign-out.
    useEffect(() => {
        supabase.auth.getSession().then(({ data }) => setSession(data.session));
        const { data } = supabase.auth.onAuthStateChange((event, s) => {
            if (event === 'PASSWORD_RECOVERY')
                setRecovery(true);
            setSession(s);
        });
        return () => data.subscription.unsubscribe();
    }, []);
    // Passed to <Dashboard /> -> useIdleSignOut(); signs out and makes Login show the idle message.
    const signOutIdle = useCallback(() => {
        setAdminState('idle');
        supabase.auth.signOut();
    }, []);
    // Passed to <SetNewPassword />; called when the new password is saved, clears the reset link from the URL.
    const finishRecovery = useCallback(() => {
        setRecovery(false);
        history.replaceState(null, '', '/admin/');
    }, []);
    // Every signed-in account is checked against the server's admin list.
    useEffect(() => {
        if (!session)
            return;
        setAdminState('checking');
        api.me().then(() => setAdminState('ok'), async (e) => {
            if (e instanceof ApiError && (e.status === 403 || e.status === 401)) {
                setAdminState(e.status === 403 ? 'denied' : 'expired');
                await supabase.auth.signOut();
            }
            else if (e instanceof ApiError && e.status === 503) {
                // The server cannot check sign-ins at all (its Supabase key is broken).
                setServerDetail(e.message);
                setAdminState('server');
            }
            else {
                setAdminState('ok'); // server unreachable: let pages show their own errors
            }
        });
    }, [session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps
    // Choose the screen from the state collected above.
    if (session === undefined)
        return _jsx("div", { className: "center", style: { minHeight: '100vh' }, children: _jsx("div", { className: "spinner" }) });
    if (recovery)
        return _jsx(SetNewPassword, { session: session, onDone: finishRecovery });
    if (!session)
        return _jsx(Login, { denied: adminState === 'denied', expired: adminState === 'expired', idle: adminState === 'idle' });
    if (adminState === 'server') {
        return (_jsx("div", { className: "login-wrap", children: _jsxs("div", { className: "card login-card", children: [_jsx("h1", { children: "Server cannot verify sign-ins" }), _jsx("div", { className: "banner banner-error", role: "alert", children: serverDetail }), _jsxs("p", { children: ["The analysis server reached Supabase but its service key was rejected, so neither this console nor the mobile app can be used until the key is updated. Set ", _jsx("code", { children: "SUPABASE_SERVICE_ROLE_KEY" }), " in", _jsx("code", { children: " ~/app/.env" }), " on the EC2 server to the current secret key from Supabase (Project Settings \u2192 API Keys), then restart the container."] }), _jsx("button", { className: "btn", onClick: () => supabase.auth.signOut(), children: "Sign out" })] }) }));
    }
    if (adminState === 'checking')
        return _jsx("div", { className: "center", style: { minHeight: '100vh' }, children: _jsx("div", { className: "spinner" }) });
    return _jsx(Dashboard, { email: session.user.email ?? '', onIdle: signOutIdle });
}
/** Screen opened from a password-reset email. Saves the new password with Supabase,
 * then calls onDone() so App continues to the dashboard. */
function SetNewPassword({ session, onDone }) {
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    if (!session) {
        return (_jsx("div", { className: "login-wrap", children: _jsxs("div", { className: "card login-card", children: [_jsx("h1", { children: "Reset link not valid" }), _jsx("div", { className: "banner banner-error", children: "This password-reset link has expired or was already used." }), _jsx("button", { className: "btn btn-primary", style: { width: '100%' }, onClick: onDone, children: "Back to sign in" })] }) }));
    }
    // Check the two fields, send the new password to Supabase, report any error on the form.
    const submit = async (e) => {
        e.preventDefault();
        if (password.length < 8)
            return setError('Use at least 8 characters.');
        if (password !== confirm)
            return setError('The two passwords do not match.');
        markActive();
        setBusy(true);
        setError(null);
        const { error: err } = await supabase.auth.updateUser({ password });
        setBusy(false);
        if (err)
            setError(err.message);
        else
            onDone();
    };
    return (_jsx("div", { className: "login-wrap", children: _jsxs("form", { className: "card login-card", onSubmit: submit, children: [_jsx("h1", { children: "Choose a new password" }), _jsx("p", { children: session.user.email }), error && _jsx("div", { className: "banner banner-error", role: "alert", children: error }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "new-password", children: "New password" }), _jsx("input", { id: "new-password", className: "input", type: "password", autoComplete: "new-password", required: true, value: password, onChange: (e) => setPassword(e.target.value) })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "confirm-password", children: "Confirm new password" }), _jsx("input", { id: "confirm-password", className: "input", type: "password", autoComplete: "new-password", required: true, value: confirm, onChange: (e) => setConfirm(e.target.value) })] }), _jsx("button", { className: "btn btn-primary", style: { width: '100%' }, disabled: busy, children: busy ? 'Saving…' : 'Save password and continue' })] }) }));
}
/** Sign-in screen (also "forgot password"). A successful sign-in creates a Supabase
 * session; App notices it through onAuthStateChange and runs the admin check. */
function Login({ denied, expired, idle }) {
    const [mode, setMode] = useState('signin');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [sent, setSent] = useState(false);
    // Ask Supabase to email a reset link that opens this website with ?reset=1 (see `recovery` in App).
    const sendReset = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
            redirectTo: `${location.origin}/admin/?reset=1`,
        });
        setBusy(false);
        if (err)
            setError(/rate limit|too many/i.test(err.message) ? 'Too many requests. Wait a minute and try again.' : err.message);
        else
            setSent(true);
    };
    if (mode === 'forgot') {
        return (_jsx("div", { className: "login-wrap", children: _jsxs("form", { className: "card login-card", onSubmit: sendReset, children: [_jsx("h1", { children: "Reset your password" }), _jsx("p", { children: "We will email you a link to choose a new password." }), sent && _jsx("div", { className: "banner banner-info", children: "If an account exists for that email, a reset link is on its way. Open it in this browser." }), error && _jsx("div", { className: "banner banner-error", role: "alert", children: error }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "reset-email", children: "Email" }), _jsx("input", { id: "reset-email", className: "input", type: "email", autoComplete: "username", required: true, value: email, onChange: (e) => setEmail(e.target.value) })] }), _jsx("button", { className: "btn btn-primary", style: { width: '100%', marginBottom: 10 }, disabled: busy, children: busy ? 'Sending…' : sent ? 'Send again' : 'Send reset link' }), _jsx("button", { type: "button", className: "btn", style: { width: '100%' }, onClick: () => { setMode('signin'); setSent(false); setError(null); }, children: "Back to sign in" })] }) }));
    }
    // Sign in with email + password. Errors are shown on the form; success is picked up by App.
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        markActive(); // a fresh sign-in starts a new 30-minute idle window
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        setBusy(false);
        if (err) {
            setError(/invalid login/i.test(err.message)
                ? 'Incorrect email or password.'
                : /not confirmed/i.test(err.message)
                    ? 'This email has not been verified yet. Use the link in the verification email first.'
                    : err.message);
        }
    };
    return (_jsx("div", { className: "login-wrap", children: _jsxs("form", { className: "card login-card", onSubmit: submit, children: [_jsxs("div", { className: "login-brand", children: [_jsx("img", { className: "brand-mark", src: brandMark, alt: "" }), _jsxs("div", { children: [_jsx("strong", { children: "PediaFracture AI" }), _jsx("small", { children: "Admin console" })] })] }), _jsx("h1", { children: "Administrator sign in" }), _jsx("p", { children: "For administrators only. Users sign in with the mobile app." }), denied && _jsx("div", { className: "banner banner-error", children: "This account has the User role, not Admin. Users sign in with the mobile app." }), expired && _jsx("div", { className: "banner banner-info", children: "Your sign-in expired. Please sign in again." }), idle && _jsx("div", { className: "banner banner-info", children: "You were signed out after 30 minutes of inactivity." }), error && _jsx("div", { className: "banner banner-error", role: "alert", children: error }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "email", children: "Email" }), _jsx("input", { id: "email", className: "input", type: "email", autoComplete: "username", required: true, value: email, onChange: (e) => setEmail(e.target.value) })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "password", children: "Password" }), _jsx("input", { id: "password", className: "input", type: "password", autoComplete: "current-password", required: true, value: password, onChange: (e) => setPassword(e.target.value) })] }), _jsx("div", { style: { textAlign: 'right', marginTop: -6, marginBottom: 14 }, children: _jsx("button", { type: "button", className: "linkish", onClick: () => { setMode('forgot'); setError(null); }, children: "Forgot password?" }) }), _jsx("button", { className: "btn btn-primary", style: { width: '100%' }, disabled: busy, children: busy ? 'Signing in…' : 'Sign in' })] }) }));
}
const PAGES = ['users', 'scans', ...MODEL_ORDER.map((m) => `ai-${m}`)];
const modelOf = (p) => (p.startsWith('ai-') ? p.slice(3) : null);
/** [title, subtitle] of a page. Shown in the page header and the sidebar buttons of Dashboard. */
function titleOf(p) {
    const m = modelOf(p);
    if (m)
        return [MODELS[m].name, `${MODELS[m].architecture} · accuracy, live results and suggestions`];
    return p === 'users'
        ? ['Users', 'Every account and its role']
        : ['Scans', 'Every X-ray analysed through the server'];
}
// Admins are signed out after 30 minutes without mouse, keyboard or touch activity,
// with a one-minute warning first. Activity in any open tab counts.
const IDLE_MS = 30 * 60_000;
const WARN_MS = 60_000;
const ACTIVITY_KEY = 'pediafracture-admin-last-activity';
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
/** Time of the last mouse/keyboard activity (shared between tabs). Read by useIdleSignOut(). */
function lastActivity() {
    try {
        return Number(localStorage.getItem(ACTIVITY_KEY)) || Date.now();
    }
    catch {
        return Date.now();
    }
}
/** Records "the admin is active now". Called on sign-in and by useIdleSignOut() on activity. */
function markActive() {
    try {
        localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    }
    catch { /* private window: this tab still tracks its own activity */ }
}
/**
 * Watches for inactivity. Result goes to: Dashboard, which shows the "Still there?"
 * warning while secondsLeft counts down and wires `stay` to its button; when time
 * runs out it calls onTimeout (App's signOutIdle).
 */
function useIdleSignOut(onTimeout) {
    const [secondsLeft, setSecondsLeft] = useState(null);
    const touch = useCallback(() => {
        markActive();
        setSecondsLeft(null);
    }, []);
    useEffect(() => {
        // A session left idle while the browser was closed is signed out on return.
        if (Date.now() - lastActivity() >= IDLE_MS)
            return onTimeout();
        touch();
        let last = 0;
        const onActivity = () => {
            // While the warning is showing, only the "Stay signed in" button keeps the session.
            if (Date.now() - last < 5_000 || document.querySelector('[data-idle-warning]'))
                return;
            last = Date.now();
            touch();
        };
        ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
        const id = setInterval(() => {
            const idle = Date.now() - lastActivity();
            if (idle >= IDLE_MS)
                onTimeout();
            else if (idle >= IDLE_MS - WARN_MS)
                setSecondsLeft(Math.ceil((IDLE_MS - idle) / 1000));
            else
                setSecondsLeft(null);
        }, 1000);
        return () => {
            ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
            clearInterval(id);
        };
    }, [onTimeout, touch]);
    return { secondsLeft, stay: touch };
}
/** The signed-in layout: sidebar + the current page. `tick` is increased by the Refresh
 * button and passed to Scans / AiModel so they reload their data. */
function Dashboard({ email, onIdle }) {
    const [page, setPage] = useState(() => {
        const h = location.hash.slice(1);
        return PAGES.includes(h) ? h : 'users';
    });
    const [tick, setTick] = useState(0);
    const [scanFilter, setScanFilter] = useState({});
    const { secondsLeft, stay } = useIdleSignOut(onIdle);
    // A new or changed scan reloads the open Scans / AI model page, same as the Refresh button.
    const live = useScanChanges(() => setTick((t) => t + 1));
    // Keep the URL hash in step with the page, so a reload opens the same page.
    useEffect(() => {
        location.hash = page;
    }, [page]);
    return (_jsxs("div", { className: "shell", children: [_jsxs("nav", { className: "sidebar", "aria-label": "Main", children: [_jsxs("div", { className: "brand", children: [_jsx("img", { className: "brand-mark", src: brandMark, alt: "" }), _jsxs("div", { children: ["PediaFracture", _jsx("small", { children: "Admin console" })] })] }), ['users', 'scans'].map((p) => (_jsx("button", { className: "nav-btn", "aria-current": page === p ? 'page' : undefined, onClick: () => { if (p === 'scans')
                            setScanFilter({}); setPage(p); }, children: titleOf(p)[0] }, p))), _jsx("div", { className: "nav-group", role: "group", "aria-label": "AI models", children: MODEL_ORDER.map((m) => (_jsx("button", { className: "nav-btn nav-sub", "aria-current": page === `ai-${m}` ? 'page' : undefined, onClick: () => setPage(`ai-${m}`), children: MODELS[m].name }, m))) }), _jsxs("div", { className: "sidebar-foot", children: [_jsx("div", { children: _jsxs("span", { className: "pill pill-good", children: [_jsx("span", { "aria-hidden": true, children: "\u2605" }), "Admin"] }) }), _jsx("div", { style: { wordBreak: 'break-all' }, children: email }), _jsx("button", { className: "btn", onClick: () => supabase.auth.signOut(), children: "Sign out" })] })] }), _jsxs("main", { className: "main", children: [_jsxs("div", { className: "page-head", children: [_jsxs("div", { children: [_jsx("h1", { children: titleOf(page)[0] }), _jsx("p", { children: titleOf(page)[1] })] }), (page === 'scans' || modelOf(page)) && (_jsxs("div", { className: "toolbar", children: [_jsx("span", { className: live ? 'pill pill-good' : 'pill pill-neutral', role: "status", "aria-live": "polite", children: live ? 'Live' : 'Reconnecting…' }), _jsx("button", { className: "btn", onClick: () => setTick((t) => t + 1), children: "Refresh" })] }))] }), page === 'users' && _jsx(Users, {}), page === 'scans' && _jsx(Scans, { tick: tick, filter: scanFilter, onFilter: setScanFilter }), modelOf(page) && _jsx(AiModel, { id: modelOf(page), tick: tick })] }), secondsLeft !== null && (_jsx("div", { className: "drawer-backdrop center", "data-idle-warning": true, role: "alertdialog", "aria-labelledby": "idle-title", "aria-describedby": "idle-body", children: _jsxs("div", { className: "card login-card", children: [_jsx("h1", { id: "idle-title", children: "Still there?" }), _jsxs("p", { id: "idle-body", children: ["For security you will be signed out in ", secondsLeft, " s because of inactivity."] }), _jsx("button", { className: "btn btn-primary", style: { width: '100%', marginBottom: 10 }, onClick: stay, autoFocus: true, children: "Stay signed in" }), _jsx("button", { className: "btn", style: { width: '100%' }, onClick: onIdle, children: "Sign out now" })] }) }))] }));
}
