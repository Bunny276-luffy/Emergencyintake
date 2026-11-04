import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  AlertCircle,
  Truck,
  Stethoscope,
  Building2,
  Radio,
  ShieldAlert,
  ArrowRight,
  Lock,
  Activity,
  PhoneCall,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';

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
      title: 'Public SOS Emergency',
      roleLabel: 'Citizen Access',
      badgeVariant: 'red' as const,
      icon: AlertCircle,
      iconColor: 'var(--accent-red)',
      iconBg: 'var(--accent-red-bg)',
      description: 'Immediate civilian emergency dispatch request with GPS location capture and incident tracking.',
      path: '/sos',
      authRequired: false,
      btnClass: 'btn-danger',
      btnText: 'Report Emergency (SOS)',
    },
    {
      id: 'dispatch',
      title: '108 Dispatch Command',
      roleLabel: 'Dispatcher / Admin',
      badgeVariant: 'red' as const,
      icon: Radio,
      iconColor: 'var(--accent-red)',
      iconBg: 'var(--accent-red-bg)',
      description: 'Central incident queue, PostGIS fleet discovery, nearest unit allocation, hospital reservation, and rerouting.',
      path: '/dispatch',
      authRequired: true,
      allowedRole: 'DISPATCHER',
      btnClass: 'btn-danger',
      btnText: 'Launch Dispatch Console',
    },
    {
      id: 'ambulance',
      title: 'Ambulance Driver',
      roleLabel: 'Field Responder',
      badgeVariant: 'blue' as const,
      icon: Truck,
      iconColor: 'var(--accent-blue)',
      iconBg: 'var(--accent-blue-bg)',
      description: 'Real-time vehicle telemetry transmission, assignment routing, scene arrival, and patient handoff.',
      path: '/ambulance',
      authRequired: true,
      allowedRole: 'AMBULANCE_DRIVER',
      btnClass: 'btn-primary',
      btnText: 'Launch Driver Console',
    },
    {
      id: 'paramedic',
      title: 'Paramedic Team',
      roleLabel: 'Clinical Care',
      badgeVariant: 'purple' as const,
      icon: Stethoscope,
      iconColor: 'var(--accent-purple)',
      iconBg: 'var(--accent-purple-bg)',
      description: 'Field clinical assessment, live vitals recording, ML triage decision support, and Gemini structured handoffs.',
      path: '/paramedic',
      authRequired: true,
      allowedRole: 'PARAMEDIC',
      btnClass: 'btn-secondary',
      btnText: 'Launch Clinical Workspace',
    },
    {
      id: 'hospital',
      title: 'Hospital / ER Operations',
      roleLabel: 'Receiving ER',
      badgeVariant: 'green' as const,
      icon: Building2,
      iconColor: 'var(--accent-green)',
      iconBg: 'var(--accent-green-bg)',
      description: 'Incoming unit pre-arrival alerts, ER bed and ICU inventory tracking, and reservation confirmation.',
      path: '/hospital',
      authRequired: true,
      allowedRole: 'HOSPITAL',
      btnClass: 'btn-success',
      btnText: 'Launch ER Dashboard',
    },
    {
      id: 'admin',
      title: 'Admin Command Center',
      roleLabel: 'Administrator',
      badgeVariant: 'amber' as const,
      icon: ShieldAlert,
      iconColor: 'var(--accent-amber)',
      iconBg: 'var(--accent-amber-bg)',
      description: 'System diagnostics, user authorization and activation, audit governance, fleet overview, and error tracking.',
      path: '/admin',
      authRequired: true,
      allowedRole: 'ADMIN',
      btnClass: 'btn-secondary',
      btnText: 'Launch Admin Console',
    },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      {/* Hero Banner */}
      <section
        style={{
          padding: '3rem 1.5rem 2.5rem',
          borderBottom: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        <div style={{ maxWidth: '850px', width: '100%' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.25rem 0.75rem',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
              marginBottom: '1rem',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            <Activity size={14} color="var(--accent-red)" />
            National Emergency Operations Grid
          </div>

          <h1
            style={{
              fontSize: '2.5rem',
              fontWeight: 800,
              fontFamily: 'var(--font-heading)',
              letterSpacing: '-0.03em',
              lineHeight: 1.15,
              color: 'var(--text-primary)',
              marginBottom: '1rem',
            }}
          >
            Mission-Critical Emergency AI Command & Dispatch
          </h1>

          <p
            style={{
              fontSize: '1.05rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
              maxWidth: '680px',
              margin: '0 auto 1.75rem',
            }}
          >
            Unified coordination connecting citizens, 108 dispatch, ambulance crews, paramedics, and hospital ERs with
            machine-learning triage and real-time spatial routing.
          </p>

          {/* Active Session Callout or Public Quick Action */}
          {user ? (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '1rem',
                padding: '0.75rem 1.25rem',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Active Operational Session
                </div>
                <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {user.username} <span style={{ color: 'var(--accent-blue)' }}>({user.role})</span>
                </div>
              </div>
              <button
                onClick={() => navigate(getDashboardPath(user.role))}
                className="btn btn-primary"
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                Go to My Workstation <ArrowRight size={15} />
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <Link
                to="/sos"
                className="btn btn-danger btn-lg"
                style={{ padding: '0.75rem 1.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <PhoneCall size={18} /> Public SOS (No Login Needed)
              </Link>
              <Link
                to="/login"
                className="btn btn-secondary btn-lg"
                style={{ padding: '0.75rem 1.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
              >
                Staff Access Sign In <ArrowRight size={16} />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Workstation Grid */}
      <section style={{ maxWidth: '1280px', width: '100%', margin: '0 auto', padding: '2.5rem 1.5rem', flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, fontFamily: 'var(--font-heading)', margin: 0 }}>
              Operational Workstations
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0' }}>
              Select your authorized console to initiate isolated operational procedures
            </p>
          </div>
        </div>

        <div className="grid-3" style={{ gap: '1.5rem' }}>
          {workstations.map((ws) => {
            const IconComponent = ws.icon;
            const isAuthorized = !ws.authRequired || (user && (user.role === ws.allowedRole || user.role === 'ADMIN'));

            return (
              <div
                key={ws.id}
                className="card workstation-card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  padding: '1.75rem',
                  border: isAuthorized && ws.id !== 'sos' && user ? '1px solid var(--accent-blue)' : undefined,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: ws.iconBg,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <IconComponent size={24} color={ws.iconColor} />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <StatusBadge label={ws.roleLabel} variant={ws.badgeVariant} size="sm" />
                      {ws.authRequired && !user && (
                        <span title="Restricted: Requires staff credentials" style={{ color: 'var(--text-muted)' }}>
                          <Lock size={14} />
                        </span>
                      )}
                    </div>
                  </div>

                  <h3
                    style={{
                      fontSize: '1.2rem',
                      fontWeight: 800,
                      fontFamily: 'var(--font-heading)',
                      marginBottom: '0.5rem',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {ws.title}
                  </h3>

                  <p
                    style={{
                      fontSize: '0.875rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.5,
                      marginBottom: '1.5rem',
                    }}
                  >
                    {ws.description}
                  </p>
                </div>

                <div>
                  {ws.authRequired && !user ? (
                    <Link
                      to="/login"
                      className="btn btn-secondary"
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        fontSize: '0.85rem',
                      }}
                    >
                      <Lock size={14} /> Sign In to Access
                    </Link>
                  ) : (
                    <Link
                      to={ws.path}
                      className={`btn ${ws.btnClass}`}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        fontSize: '0.85rem',
                        fontWeight: 700,
                      }}
                    >
                      {ws.btnText} <ArrowRight size={15} />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
