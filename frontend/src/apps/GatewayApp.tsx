import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ArrowRight, Lock, PhoneCall } from 'lucide-react';

interface GatewayAppProps {
  wsConnected?: boolean;
}

export const GatewayApp: React.FC<GatewayAppProps> = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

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

  const workstations = [
    {
      id: 'sos',
      title: 'Public SOS',
      tag: 'NO LOGIN',
      badge: 'red',
      meta: 'EN/TE/HI Regex NLP · OpenCV Hazard Check · 200m Dedup',
      path: '/sos',
      authRequired: false,
      cta: 'Open SOS Console',
    },
    {
      id: 'dispatch',
      title: '108 Dispatch CAD',
      tag: 'DISPATCHER',
      badge: 'red',
      meta: 'ALS/BLS Capability Graph · 20m Bed-Hold · 800m Corridor',
      path: '/dispatch',
      authRequired: true,
      allowedRole: 'DISPATCHER',
      cta: 'Open CAD Console',
    },
    {
      id: 'ambulance',
      title: 'Ambulance Driver',
      tag: 'FLEET',
      badge: 'blue',
      meta: 'GPS Telemetry · 5-Step Lifecycle · Route Map',
      path: '/ambulance',
      authRequired: true,
      allowedRole: 'AMBULANCE_DRIVER',
      cta: 'Open Driver Console',
    },
    {
      id: 'paramedic',
      title: 'Paramedic Clinical',
      tag: 'PARAMEDIC',
      badge: 'purple',
      meta: 'NEWS2 + Shock Index · PM RAHAT Pre-Auth · SHA-256 SBAR',
      path: '/paramedic',
      authRequired: true,
      allowedRole: 'PARAMEDIC',
      cta: 'Open Clinical Console',
    },
    {
      id: 'hospital',
      title: 'Hospital ER',
      tag: 'HOSPITAL',
      badge: 'green',
      meta: '20m ICU Bed-Hold · Capacity Grid · SBAR Verification',
      path: '/hospital',
      authRequired: true,
      allowedRole: 'HOSPITAL',
      cta: 'Open ER Console',
    },
    {
      id: 'admin',
      title: 'Admin Operations',
      tag: 'ADMIN',
      badge: 'amber',
      meta: 'Engine Health · RBAC Directory · Audit Log Stream',
      path: '/admin',
      authRequired: true,
      allowedRole: 'ADMIN',
      cta: 'Open Admin Console',
    },
  ];

  const engines = [
    'NEWS2 + Shock Index Floor',
    'Split-Conformal ESI (α=0.05)',
    'OpenCV Hazard Detection',
    'EN / TE / HI Regex NLP',
    'Haversine 200m Dedup',
    'ALS/BLS Capability Routing',
  ];

  return (
    <div style={{ maxWidth: '1240px', width: '100%', margin: '0 auto', padding: '1.75rem 1.25rem', flex: 1 }}>
      {/* Compact Command Header */}
      <div
        className="card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1.25rem',
          padding: '1.5rem 1.75rem',
          marginBottom: '1.25rem',
          borderLeft: '3px solid var(--accent-red)',
        }}
      >
        <div style={{ maxWidth: '720px' }}>
          <div
            style={{
              fontSize: '0.7rem',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-muted)',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginBottom: '0.4rem',
            }}
          >
            DETERMINISTIC 108 EMS & TRAUMA COORDINATION · LOCAL SIMULATION PROTOTYPE
          </div>
          <h1
            style={{
              fontSize: '1.75rem',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              lineHeight: 1.2,
              marginBottom: '0.45rem',
            }}
          >
            EVAKUATOR Golden-Hour Command Grid
          </h1>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.45, margin: 0 }}>
            Core triage, scene hazard checks, voice parsing, deduplication, and routing execute strictly on internal deterministic algorithms with zero external cloud LLM dependency.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.625rem', flexWrap: 'wrap' }}>
          <Link to="/sos" className="btn btn-danger" style={{ padding: '0.7rem 1.25rem', fontWeight: 700 }}>
            <PhoneCall size={16} /> Public SOS
          </Link>
          {user ? (
            <button
              onClick={() => navigate(getDashboardPath(user.role))}
              className="btn btn-primary"
              style={{ padding: '0.7rem 1.15rem' }}
            >
              My Console <ArrowRight size={15} />
            </button>
          ) : (
            <Link to="/login" className="btn btn-secondary" style={{ padding: '0.7rem 1.15rem' }}>
              Staff Login <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </div>

      {/* Engine Strip */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '1.25rem',
        }}
      >
        {engines.map((eng) => (
          <span
            key={eng}
            style={{
              fontSize: '0.72rem',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-secondary)',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '4px',
              padding: '0.3rem 0.6rem',
            }}
          >
            {eng}
          </span>
        ))}
      </div>

      {/* 6 Workstations Grid */}
      <div className="grid-3" style={{ gap: '0.875rem' }}>
        {workstations.map((ws) => {
          const isMine = !ws.authRequired || (user && user.role === ws.allowedRole);
          return (
            <div
              key={ws.id}
              className="card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '1.25rem',
                borderColor: isMine && ws.authRequired ? 'var(--accent-blue)' : 'var(--border-color)',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.7rem' }}>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{ws.title}</h2>
                  <span className={`badge badge-${ws.badge}`} style={{ fontSize: '0.62rem' }}>
                    {ws.tag}
                  </span>
                </div>
                <p
                  style={{
                    fontSize: '0.78rem',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                    marginBottom: '1rem',
                  }}
                >
                  {ws.meta}
                </p>
              </div>

              {ws.authRequired && !user ? (
                <Link to="/login" className="btn btn-secondary" style={{ width: '100%', padding: '0.5rem', fontSize: '0.8rem' }}>
                  <Lock size={13} /> Sign In
                </Link>
              ) : (
                <Link
                  to={ws.path}
                  className={`btn ${ws.id === 'sos' ? 'btn-danger' : 'btn-secondary'}`}
                  style={{ width: '100%', padding: '0.5rem', fontSize: '0.8rem' }}
                >
                  {ws.cta} <ArrowRight size={14} />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
