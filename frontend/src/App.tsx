import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom';
import { AmbulanceDriverApp } from './apps/AmbulanceDriverApp';
import { ParamedicTeamApp } from './apps/ParamedicTeamApp';
import { HospitalERApp } from './apps/HospitalERApp';
import { DispatchCenterApp } from './apps/DispatchCenterApp';
import { AdminCommandCenterApp } from './apps/AdminCommandCenterApp';
import { PublicSOSApp } from './apps/PublicSOSApp';
import { LoginApp } from './apps/LoginApp';
import { RegisterApp } from './apps/RegisterApp';
import { GatewayApp } from './apps/GatewayApp';
import { Navbar } from './components/Navbar';
import { socketService } from './services/socket';
import { AuthProvider, useAuth, AuthContext } from './context/AuthContext';
import { ShieldAlert, ArrowLeft } from 'lucide-react';

// Re-export for any existing consumers
export { useAuth, AuthContext };

const AuthGuard: React.FC<{ children: React.ReactNode; allowedRole?: string }> = ({
  children,
  allowedRole,
}) => {
  const { user, token } = useAuth();

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRole && user.role !== allowedRole) {
    return (
      <div
        style={{
          minHeight: '60vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2rem',
        }}
      >
        <div
          className="card"
          style={{
            maxWidth: '480px',
            width: '100%',
            textAlign: 'center',
            borderColor: 'var(--accent-red)',
            padding: '2.5rem 1.5rem',
          }}
        >
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'var(--accent-red-bg)',
              color: 'var(--accent-red)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1.25rem',
            }}
          >
            <ShieldAlert size={32} />
          </div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
            Access Restricted
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem', lineHeight: 1.5 }}>
            Your account ({user.username} &mdash; <strong>{user.role}</strong>) does not have operational clearance for this workstation.
          </p>
          <Link
            to="/"
            className="btn btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', margin: '0 auto' }}
          >
            <ArrowLeft size={16} /> Return to Operations Gateway
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const WorkstationWrapper: React.FC<{
  children: React.ReactNode;
  appTitle: string;
  roleBadge: { label: string; color: 'red' | 'blue' | 'green' | 'purple' | 'amber' };
  wsConnected: boolean;
  publicAccess?: boolean;
}> = ({ children, appTitle, roleBadge, wsConnected }) => {
  const { user, logout } = useAuth();

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar
        wsConnected={wsConnected}
        appTitle={appTitle}
        roleBadge={roleBadge}
        user={user}
        onLogout={logout}
      />
      <div style={{ flex: 1, padding: '1rem 0' }}>
        {children}
      </div>
    </div>
  );
};

const AppRoutes: React.FC = () => {
  const { token, user, logout } = useAuth();
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    if (token) {
      const socket = socketService.connect();
      setWsConnected(socket.connected);

      const handleConnect = () => setWsConnected(true);
      const handleDisconnect = () => setWsConnected(false);

      socket.on('connect', handleConnect);
      socket.on('disconnect', handleDisconnect);

      return () => {
        socket.off('connect', handleConnect);
        socket.off('disconnect', handleDisconnect);
      };
    } else {
      setWsConnected(false);
    }
  }, [token]);

  return (
    <Routes>
      {/* Operations Gateway */}
      <Route
        path="/"
        element={
          <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
            <Navbar wsConnected={wsConnected} user={user} onLogout={logout} />
            <GatewayApp wsConnected={wsConnected} />
          </div>
        }
      />

      {/* Auth */}
      <Route path="/login" element={<LoginApp />} />
      <Route path="/register" element={<RegisterApp />} />

      {/* Workstation 1: Public SOS Emergency (Citizen Access) */}
      <Route
        path="/sos"
        element={
          <WorkstationWrapper
            appTitle="Public SOS Emergency Portal"
            roleBadge={{ label: 'Citizen Access', color: 'red' }}
            wsConnected={wsConnected}
            publicAccess={true}
          >
            <PublicSOSApp />
          </WorkstationWrapper>
        }
      />

      {/* Workstation 2: 108 Dispatch Command */}
      <Route
        path="/dispatch"
        element={
          <AuthGuard allowedRole="DISPATCHER">
            <WorkstationWrapper
              appTitle="108 Dispatch Command Console"
              roleBadge={{ label: 'Dispatch Control', color: 'red' }}
              wsConnected={wsConnected}
            >
              <DispatchCenterApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      {/* Workstation 3: Ambulance Driver Mobile Console */}
      <Route
        path="/ambulance"
        element={
          <AuthGuard allowedRole="AMBULANCE_DRIVER">
            <WorkstationWrapper
              appTitle="Ambulance Driver Mobile Console"
              roleBadge={{ label: 'Field Responder', color: 'blue' }}
              wsConnected={wsConnected}
            >
              <AmbulanceDriverApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      {/* Workstation 4: Paramedic Clinical Workspace */}
      <Route
        path="/paramedic"
        element={
          <AuthGuard allowedRole="PARAMEDIC">
            <WorkstationWrapper
              appTitle="Paramedic Clinical Workspace"
              roleBadge={{ label: 'Clinical Care', color: 'purple' }}
              wsConnected={wsConnected}
            >
              <ParamedicTeamApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      {/* Workstation 5: Hospital ER Receiving Dashboard */}
      <Route
        path="/hospital"
        element={
          <AuthGuard allowedRole="HOSPITAL">
            <WorkstationWrapper
              appTitle="Hospital ER Receiving Dashboard"
              roleBadge={{ label: 'Receiving ER', color: 'green' }}
              wsConnected={wsConnected}
            >
              <HospitalERApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      {/* Workstation 6: Admin Command Center Monitoring */}
      <Route
        path="/admin"
        element={
          <AuthGuard allowedRole="ADMIN">
            <WorkstationWrapper
              appTitle="Admin Command Center Monitoring"
              roleBadge={{ label: 'Global Audit', color: 'amber' }}
              wsConnected={wsConnected}
            >
              <AdminCommandCenterApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="app-container">
          <main className="app-view" style={{ padding: 0 }}>
            <AppRoutes />
          </main>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
