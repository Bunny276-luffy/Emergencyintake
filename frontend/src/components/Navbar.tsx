import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { ThemeToggle } from './ThemeToggle';
import { api } from '../services/api';
import {
  Activity,
  Wifi,
  WifiOff,
  Server,
  LogOut,
  AlertCircle,
  LogIn,
  UserPlus,
  LayoutDashboard,
} from 'lucide-react';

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
  const [apiStatus, setApiStatus] = useState<'CHECKING' | 'AVAILABLE' | 'UNAVAILABLE'>('CHECKING');
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    let isMounted = true;
    const checkApi = async () => {
      try {
        const isOk = await api.checkHealth();
        if (isMounted) {
          setApiStatus(isOk ? 'AVAILABLE' : 'UNAVAILABLE');
        }
      } catch {
        if (isMounted) {
          setApiStatus('UNAVAILABLE');
        }
      }
    };
    checkApi();
    const interval = setInterval(checkApi, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const getDashboardPath = (role: string) => {
    switch (role) {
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

  const isSOS = location.pathname === '/sos';
  const isLogin = location.pathname === '/login';
  const isRegister = location.pathname === '/register';

  return (
    <header className="portal-header" style={{ padding: '0.75rem 1.5rem' }}>
      {/* Left: Brand & Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', textDecoration: 'none' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--accent-red)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 2px 4px rgba(211, 47, 47, 0.4)',
            }}
          >
            <Activity size={20} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span
              style={{
                fontSize: '1rem',
                fontWeight: 800,
                fontFamily: 'var(--font-heading)',
                letterSpacing: '-0.02em',
                lineHeight: 1.1,
                color: 'var(--text-primary)',
              }}
            >
              EMERGENCY AI
            </span>
            <span
              style={{
                fontSize: '0.65rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
              }}
            >
              Command Operations
            </span>
          </div>
        </Link>

        {appTitle && (
          <>
            <span style={{ color: 'var(--border-color)', fontSize: '1.2rem', fontWeight: 300 }}>|</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.95rem', fontWeight: 700, fontFamily: 'var(--font-heading)' }}>
                {appTitle}
              </span>
              {roleBadge && (
                <span
                  className={`badge badge-${roleBadge.color}`}
                  style={{ fontSize: '0.65rem', padding: '0.15rem 0.5rem', fontWeight: 700 }}
                >
                  {roleBadge.label}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Right: Actions, System Health & Identity */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
        {/* Live Connectivity Badges */}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <span
            className={`badge badge-${wsConnected ? 'green' : 'red'}`}
            style={{ fontSize: '0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.2rem 0.5rem' }}
            title={wsConnected ? 'Socket.IO live stream active' : 'Real-time WebSocket disconnected'}
          >
            {wsConnected ? <Wifi size={11} /> : <WifiOff size={11} />}
            {wsConnected ? 'WS LIVE' : 'WS OFFLINE'}
          </span>
          <span
            className={`badge badge-${apiStatus === 'AVAILABLE' ? 'green' : apiStatus === 'CHECKING' ? 'amber' : 'red'}`}
            style={{ fontSize: '0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.2rem 0.5rem' }}
            title={apiStatus === 'AVAILABLE' ? 'REST API operational' : 'REST API unreachable'}
          >
            <Server size={11} />
            {apiStatus === 'AVAILABLE' ? 'API ONLINE' : apiStatus === 'CHECKING' ? 'CHECKING' : 'API OFFLINE'}
          </span>
        </div>

        {/* Quick Emergency SOS CTA if not currently on /sos */}
        {!isSOS && (
          <Link
            to="/sos"
            className="btn btn-danger"
            style={{
              padding: '0.35rem 0.75rem',
              fontSize: '0.75rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              letterSpacing: '0.02em',
            }}
          >
            <AlertCircle size={14} /> Public SOS
          </Link>
        )}

        {/* User Identity / Auth Navigation */}
        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <button
              onClick={() => navigate(getDashboardPath(user.role))}
              className="btn btn-secondary"
              style={{
                padding: '0.35rem 0.75rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
              title="Go to Assigned Workstation"
            >
              <LayoutDashboard size={14} />
              <span>{user.username}</span>
              <span className="badge badge-purple" style={{ fontSize: '0.6rem', padding: '0.1rem 0.35rem' }}>
                {user.role}
              </span>
            </button>

            {onLogout && (
              <button
                onClick={onLogout}
                className="btn btn-secondary"
                style={{
                  padding: '0.35rem 0.65rem',
                  fontSize: '0.75rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}
                title="Sign Out"
              >
                <LogOut size={14} /> Logout
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {!isLogin && (
              <Link
                to="/login"
                className="btn btn-secondary"
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <LogIn size={14} /> Staff Sign In
              </Link>
            )}
            {!isRegister && (
              <Link
                to="/register"
                className="btn btn-secondary"
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <UserPlus size={14} /> Register
              </Link>
            )}
          </div>
        )}

        <ThemeToggle />
      </div>
    </header>
  );
};
