import { useState, type FormEvent } from 'react';
import { loginWithToken } from '../api/client';
import { IconEye } from './Icons';

interface LoginViewProps {
  onSuccess: () => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const value = token.trim();
    if (!value) {
      setError('请输入访问 Token');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await loginWithToken(value);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={e => { void handleSubmit(e); }}>
        <img className="login-logo" src="/icon.svg" alt="VAC" />
        <h1>VAC Web</h1>
        <p>输入服务端控制台打印的访问 Token，或直接打开带 ?token= 的固定登录链接。</p>
        <div className="field">
          <label htmlFor="vac-token">Access Token</label>
          <div className="input-with-action">
            <input
              id="vac-token"
              className="input"
              type={showToken ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="粘贴 Token…"
              value={token}
              onChange={e => setToken(e.target.value)}
              autoFocus
            />
            <button
              type="button"
              className="input-action-btn"
              aria-label={showToken ? '隐藏 Token' : '显示 Token'}
              onClick={() => setShowToken(v => !v)}
            >
              <IconEye off={showToken} size={16} />
            </button>
          </div>
        </div>
        {error && <div className="notice-line error">{error}</div>}
        <button type="submit" className="btn primary" disabled={loading}>
          {loading ? '正在验证…' : '登录'}
        </button>
      </form>
    </div>
  );
}
