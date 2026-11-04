import React, { useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Activity,
  AlertTriangle,
  LogIn,
  Eye,
  EyeOff,
  Info,
} from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';

interface LoginProps {
  onLoginSuccess?: (user: any, token: string) => void;
}

export const LoginApp: React.FC<LoginProps> = ({ onLoginSuccess }) => {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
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
      const res = await api.login({ username: username.trim(), password });
      if (onLoginSuccess) {
        onLoginSuccess(res.user, res.token);
      } else {
        login(res.user, res.token);
      }

      // Role-based routing to designated workstation
      switch (res.user.role) {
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
      setError(err.message || 'Authentication failed. Please verify your username and password.');
    } finally {
      setLoading(false);
    }
  };

  const setDemoCredentials = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError(null);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-primary)',
        padding: '2rem 1rem',
      }}
    >
      <div className="card" style={{ maxWidth: '440px', width: '100%', padding: '2.5rem 2rem' }}>
        {/* Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              width: '60px',
              height: '60px',
              borderRadius: '50%',
              backgroundColor: 'var(--accent-red-bg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem',
              color: 'var(--accent-red)',
            }}
          >
            <Activity size={32} />
          </div>
          <h1
            style={{
              fontSize: '1.45rem',
              fontWeight: 800,
              fontFamily: 'var(--font-heading)',
              color: 'var(--text-primary)',
              textAlign: 'center',
            }}
          >
            Staff Operations Sign In
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.25rem', textAlign: 'center' }}>
            National Emergency AI Response Command
          </p>
        </div>

        {error && (
          <div
            style={{
              backgroundColor: 'var(--accent-red-bg)',
              border: '1px solid var(--accent-red)',
              borderRadius: 'var(--radius-sm)',
              padding: '0.75rem 1rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.625rem',
            }}
          >
            <AlertTriangle size={18} color="var(--accent-red)" style={{ flexShrink: 0 }} />
            <span style={{ fontSize: '0.85rem', color: 'var(--accent-red)', fontWeight: 600 }}>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="username" className="form-label">
              Username or ID
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. DISP-001, AMB-01"
              required
              autoFocus
            />
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="password" className="form-label">
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                style={{ width: '100%', paddingRight: '2.5rem' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '0.625rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)',
                }}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={loading}
            style={{ marginTop: '0.5rem', width: '100%' }}
          >
            {loading ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Activity size={18} className="spin" /> Verifying Credentials...
              </span>
            ) : (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <LogIn size={18} /> Authenticate & Launch
              </span>
            )}
          </button>
        </form>

        {/* Demo Fast-Switch Pills (Development / Demonstration convenience) */}
        <div style={{ marginTop: '1.5rem', padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.75rem', fontWeight: 600 }}>
            <Info size={13} />
            <span>Demo Test Credentials:</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            <button
              type="button"
              onClick={() => setDemoCredentials('DISP-001', 'Dispatcher@2026')}
              className="btn btn-secondary"
              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
            >
              108 Dispatch
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('AMB-01', 'Driver@2026')}
              className="btn btn-secondary"
              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
            >
              Ambulance
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('PARAMEDIC_UNIT_1', 'Paramedic@2026')}
              className="btn btn-secondary"
              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
            >
              Paramedic
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('HOSP-01', 'Hospital@2026')}
              className="btn btn-secondary"
              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
            >
              Hospital ER
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('ADMIN-001', 'AdminSecure@2026')}
              className="btn btn-secondary"
              style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
            >
              Admin
            </button>
          </div>
        </div>

        {/* Links to Register & SOS */}
        <div
          style={{
            marginTop: '1.75rem',
            textAlign: 'center',
            borderTop: '1px solid var(--border-color)',
            paddingTop: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
            New responder or unit?{' '}
            <Link to="/register" style={{ color: 'var(--accent-blue)', fontWeight: 600 }}>
              Request staff registration
            </Link>
          </p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
            Civilian emergency? No login required.{' '}
            <Link to="/sos" style={{ color: 'var(--accent-red)', fontWeight: 700 }}>
              Launch Public SOS Portal
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};
