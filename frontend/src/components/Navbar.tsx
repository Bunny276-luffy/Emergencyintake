import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, LogOut, LogIn } from 'lucide-react';

interface NavbarProps {
  wsConnected: boolean;
  appTitle?: string;
  roleBadge?: { label: string; color: 'red' | 'blue' | 'green' | 'purple' | 'amber' };
  user?: any;
  onLogout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  wsConnected,
  appTitle,
  roleBadge,
  user,
  onLogout,
}) => {
  const navigate = useNavigate();

  const getDashboardPath = (role: string) => {
    switch (role) {
      case 'CITIZEN':
        return '/sos';
      case 'DISPATCHER':
        return '/dispatch';
      case 'AMBULANCE_DRIVER':
        return '/ambulance';
      case 'PARAMEDIC':
        return '/paramedic';
      case 'HOSPITAL':
        return '/hospital';
      case 'ADMIN':
        return '/admin';
      default:
        return '/';
    }
  };

  return (
    <header
      className="portal-header"
      style={{
        padding: '0.6rem 1.25rem',
        height: '52px',
        backgroundColor: '#0E1219',
        borderBottom: '1px solid #1E2633',
      }}
    >
      {/* Left: Brand + Workspace Title */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
        <Link
          to="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            textDecoration: 'none',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '4px',
              backgroundColor: 'var(--accent-red)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
            }}
          >
            <Activity size={16} />
          </div>
          <span
            style={{
              fontSize: '0.9rem',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
            }}
          >
            EVAKUATOR
          </span>
          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              whiteSpace: 'nowrap',
            }}
          >
            108 EMS
          </span>
        </Link>

        {appTitle && (
          <>
            <span style={{ color: '#2E3A4D', fontSize: '0.95rem', flexShrink: 0 }}>/</span>
            <span
              style={{
                fontSize: '0.88rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                whiteSpace: 'nowrap',
              }}
            >
              {appTitle}
            </span>
          </>
        )}
      </div>

      {/* Right: Minimal Auth Control */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexShrink: 0 }}>
        {user ? (
          <>
            {wsConnected && (
              <span
                title="Realtime CAD stream connected"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.68rem',
                  fontFamily: 'var(--font-mono)',
                  color: '#6EE7B7',
                  whiteSpace: 'nowrap',
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    backgroundColor: '#10B981',
                  }}
                />
                LIVE
              </span>
            )}
            {user.role === 'CITIZEN' && (
              <Link
                to="/sos"
                className="btn btn-secondary"
                style={{
                  padding: '0.28rem 0.6rem',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                My SOS
              </Link>
            )}
            <button
              onClick={() => navigate(getDashboardPath(user.role))}
              className="btn btn-secondary"
              style={{
                padding: '0.28rem 0.6rem',
                fontSize: '0.72rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
              title="Open assigned console"
            >
              <span style={{ fontFamily: 'var(--font-mono)' }}>{user.fullName || user.username}</span>
              <span
                className={`badge badge-${roleBadge?.color || (user.role === 'CITIZEN' ? 'blue' : 'blue')}`}
                style={{ fontSize: '0.6rem', padding: '0.08rem 0.35rem', whiteSpace: 'nowrap' }}
              >
                {user.role.replace('_', ' ')}
              </span>
            </button>
            {onLogout && (
              <button
                onClick={onLogout}
                className="btn btn-secondary"
                style={{
                  padding: '0.28rem 0.6rem',
                  fontSize: '0.72rem',
                  whiteSpace: 'nowrap',
                }}
                title="Sign out"
              >
                <LogOut size={13} /> Sign Out
              </button>
            )}
          </>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Link
              to="/register"
              className="btn btn-secondary"
              style={{
                padding: '0.32rem 0.65rem',
                fontSize: '0.74rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              Create Account
            </Link>
            <Link
              to="/login"
              className="btn btn-primary"
              style={{
                padding: '0.32rem 0.72rem',
                fontSize: '0.74rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              <LogIn size={13} /> Sign In
            </Link>
          </div>
        )}
      </div>
    </header>
  );
};
