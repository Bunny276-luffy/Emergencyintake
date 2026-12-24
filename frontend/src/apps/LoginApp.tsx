import React, { useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Activity, AlertTriangle, LogIn, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';

interface LoginProps {
  onLoginSuccess?: (user: any, token: string) => void;
}

export const LoginApp: React.FC<LoginProps> = ({ onLoginSuccess }) => {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await api.login({ username: identifier.trim(), password });
      if (onLoginSuccess) {
        onLoginSuccess(res.user, res.token);
      } else {
        login(res.user, res.token, res.refreshToken);
      }

      switch (res.user.role) {
        case 'CITIZEN':
          navigate('/sos');
          break;
        case 'DISPATCHER':
          navigate('/dispatch');
          break;
        case 'AMBULANCE_DRIVER':
          navigate('/ambulance');
          break;
        case 'PARAMEDIC':
          navigate('/paramedic');
          break;
        case 'HOSPITAL':
          navigate('/hospital');
          break;
        case 'ADMIN':
          navigate('/admin');
          break;
        default:
          navigate('/');
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0B0E14',
        padding: '1.5rem 1rem',
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: '420px',
          width: '100%',
          padding: '1.75rem',
          backgroundColor: '#12161F',
          border: '1px solid #1E2633',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '4px',
                backgroundColor: 'var(--accent-red)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <Activity size={18} />
            </div>
            <div>
              <div style={{ fontSize: '1.02rem', fontWeight: 800, lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                EVAKUATOR
              </div>
              <div style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                108 EMS &amp; CITIZEN ACCESS
              </div>
            </div>
          </div>
          <Link to="/" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <ArrowLeft size={13} /> Home
          </Link>
        </div>

        {/* Sign In | Create Account Tab Toggle */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.25rem',
            padding: '0.25rem',
            backgroundColor: '#0B0E14',
            border: '1px solid #1E2633',
            borderRadius: '4px',
            marginBottom: '1.25rem',
          }}
        >
          <div
            style={{
              textAlign: 'center',
              padding: '0.45rem',
              fontSize: '0.8rem',
              fontWeight: 700,
              borderRadius: '3px',
              backgroundColor: '#1E2633',
              color: '#F3F4F6',
            }}
          >
            Sign In
          </div>
          <Link
            to="/register"
            style={{
              textAlign: 'center',
              padding: '0.45rem',
              fontSize: '0.8rem',
              fontWeight: 500,
              borderRadius: '3px',
              color: 'var(--text-muted)',
              textDecoration: 'none',
            }}
          >
            Create Account
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              backgroundColor: 'var(--accent-red-bg)',
              border: '1px solid var(--accent-red)',
              borderRadius: '4px',
              padding: '0.6rem 0.75rem',
              marginBottom: '1rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.8rem',
              color: '#FCA5A5',
            }}
          >
            <AlertTriangle size={15} style={{ flexShrink: 0 }} /> <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="identifier" className="form-label" style={{ fontSize: '0.78rem' }}>
              Email, Mobile, or Operator ID
            </label>
            <input
              id="identifier"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="name@example.com or Operator ID"
              style={{ fontFamily: 'var(--font-mono)', padding: '0.62rem 0.75rem', fontSize: '0.84rem' }}
              autoComplete="username"
              required
              autoFocus
            />
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="password" className="form-label" style={{ fontSize: '0.78rem' }}>
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                style={{ width: '100%', padding: '0.62rem 2.25rem 0.62rem 0.75rem', fontSize: '0.84rem' }}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '0.6rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
            style={{ width: '100%', marginTop: '0.25rem', padding: '0.68rem', fontWeight: 700 }}
          >
            <LogIn size={15} /> {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '0.9rem',
            borderTop: '1px solid #1E2633',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.76rem',
            color: 'var(--text-muted)',
          }}
        >
          <Link to="/sos" style={{ color: 'var(--accent-red)', fontWeight: 700 }}>
            Emergency SOS (No Login)
          </Link>
          <Link to="/register" style={{ color: 'var(--accent-blue)', fontWeight: 600 }}>
            New Account &rarr;
          </Link>
        </div>
      </div>

      <div style={{ marginTop: '0.9rem', fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', textAlign: 'center' }}>
        JWT Access + Refresh Sessions · bcrypt Password Hashing · Strict Role Isolation
      </div>
    </div>
  );
};
