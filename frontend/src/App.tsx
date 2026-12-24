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
            maxWidth: '460px',
            width: '100%',
            textAlign: 'center',
            borderColor: 'var(--accent-red)',
            padding: '2rem 1.5rem',
          }}
        >
          <ShieldAlert size={28} color="var(--accent-red)" style={{ marginBottom: '0.75rem' }} />
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>
            Access Restricted
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 }}>
            Account <span style={{ fontFamily: 'var(--font-mono)' }}>{user.username}</span> ({user.role}) is not authorized for this console.
          </p>
          <Link to="/" className="btn btn-primary">
            <ArrowLeft size={15} /> Return to Gateway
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
      <div style={{ flex: 1 }}>{children}</div>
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
      <Route
        path="/"
        element={
          <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
            <Navbar wsConnected={wsConnected} user={user} onLogout={logout} />
            <GatewayApp wsConnected={wsConnected} />
          </div>
        }
      />

      <Route path="/login" element={<LoginApp />} />
      <Route path="/register" element={<RegisterApp />} />

      <Route
        path="/sos"
        element={
          <WorkstationWrapper
            appTitle="Public SOS"
            roleBadge={{ label: 'SOS', color: 'red' }}
            wsConnected={wsConnected}
          >
            <PublicSOSApp />
          </WorkstationWrapper>
        }
      />

      <Route
        path="/dispatch"
        element={
          <AuthGuard allowedRole="DISPATCHER">
            <WorkstationWrapper
              appTitle="108 Dispatch CAD"
              roleBadge={{ label: 'DISPATCH', color: 'red' }}
              wsConnected={wsConnected}
            >
              <DispatchCenterApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      <Route
        path="/ambulance"
        element={
          <AuthGuard allowedRole="AMBULANCE_DRIVER">
            <WorkstationWrapper
              appTitle="Ambulance Driver"
              roleBadge={{ label: 'FLEET', color: 'blue' }}
              wsConnected={wsConnected}
            >
              <AmbulanceDriverApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      <Route
        path="/paramedic"
        element={
          <AuthGuard allowedRole="PARAMEDIC">
            <WorkstationWrapper
              appTitle="Paramedic Clinical"
              roleBadge={{ label: 'CLINICAL', color: 'purple' }}
              wsConnected={wsConnected}
            >
              <ParamedicTeamApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      <Route
        path="/hospital"
        element={
          <AuthGuard allowedRole="HOSPITAL">
            <WorkstationWrapper
              appTitle="Hospital ER"
              roleBadge={{ label: 'ER', color: 'green' }}
              wsConnected={wsConnected}
            >
              <HospitalERApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      <Route
        path="/admin"
        element={
          <AuthGuard allowedRole="ADMIN">
            <WorkstationWrapper
              appTitle="Admin Operations"
              roleBadge={{ label: 'ADMIN', color: 'amber' }}
              wsConnected={wsConnected}
            >
              <AdminCommandCenterApp />
            </WorkstationWrapper>
          </AuthGuard>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="app-container">
          <main className="app-view" style={{ padding: 0, maxWidth: '100%' }}>
            <AppRoutes />
          </main>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
