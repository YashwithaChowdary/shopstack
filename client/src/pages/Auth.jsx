import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context.jsx';
import { ErrorBox } from '../components.jsx';

const DEMO = [
  ['Customer', 'demo@shop.test', 'Demo123!'],
  ['Admin', 'admin@shop.test', 'Admin123!'],
];

function AuthPage({ mode }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state && location.state.from) || '/';
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isLogin = mode === 'login';

  if (user && !busy) return <Navigate to={from} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        <h1>{isLogin ? 'Log in' : 'Create an account'}</h1>
        {from !== '/' && <p className="muted">Log in to continue.</p>}
        {error && <ErrorBox message={error} />}
        {!isLogin && (
          <div className="field">
            <label htmlFor="auth-name">Name</label>
            <input id="auth-name" type="text" autoComplete="name" required value={form.name} onChange={set('name')} />
          </div>
        )}
        <div className="field">
          <label htmlFor="auth-email">Email</label>
          <input id="auth-email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        </div>
        <div className="field">
          <label htmlFor="auth-password">Password</label>
          <input id="auth-password" type="password" required minLength={isLogin ? undefined : 8}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            value={form.password} onChange={set('password')} />
          {!isLogin && <span className="muted small">At least 8 characters.</span>}
        </div>
        <button type="submit" className="btn btn-primary btn-large btn-block" disabled={busy}>
          {busy ? 'Please wait…' : isLogin ? 'Log in' : 'Create account'}
        </button>
        <p className="muted">
          {isLogin
            ? <>New here? <Link to="/register" state={location.state}>Create an account</Link></>
            : <>Already registered? <Link to="/login" state={location.state}>Log in</Link></>}
        </p>
      </form>

      {isLogin && (
        <aside className="card demo-accounts">
          <h2>Demo accounts</h2>
          <p className="muted small">These exist in the sample data. Pick one to fill in the form.</p>
          {DEMO.map(([label, email, password]) => (
            <div key={email} className="demo-account">
              <div>
                <strong>{label}</strong>
                <code>{email}</code>
                <code>{password}</code>
              </div>
              <button type="button" className="btn btn-small"
                onClick={() => setForm({ ...form, email, password })}>Use</button>
            </div>
          ))}
        </aside>
      )}
    </div>
  );
}

export const Login = () => <AuthPage mode="login" />;
export const Register = () => <AuthPage mode="register" />;
