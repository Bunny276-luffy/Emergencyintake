import React, { useEffect, useState } from 'react';
import type { SystemHealthReport, SystemErrorRecord, AuditLogEntry, Ambulance, Hospital } from '../types';
import { api } from '../services/api';
import { socketService } from '../services/socket';
import {
  ShieldAlert,
  AlertOctagon,
  CheckCircle2,
  RefreshCw,
  FileText,
  Truck,
  Building2,
  Users,
  UserCheck,
  UserX,
  UserPlus,
  Trash2,
  Activity,
  Check,
  Clock,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { Modal } from '../components/Modal';

export const AdminCommandCenterApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'TELEMETRY' | 'USERS'>('TELEMETRY');
  const [health, setHealth] = useState<SystemHealthReport | null>(null);
  const [errors, setErrors] = useState<SystemErrorRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [fleet, setFleet] = useState<Ambulance[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // User management state
  const [userFilter, setUserFilter] = useState<'ALL' | 'PENDING' | 'ACTIVE'>('ALL');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [userActionLoading, setUserActionLoading] = useState<string | null>(null);
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    role: 'DISPATCHER',
    email: '',
    phone: '',
    ambulanceId: '',
    hospitalId: '',
    paramedicId: '',
    isActive: true,
  });

  const fetchAdminData = async () => {
    setLoading(true);
    setApiError(null);
    try {
      const [hReportRes, errListRes, auditListRes, sysStatsRes, fleetListRes, hospListRes, userListRes] =
        await Promise.allSettled([
          api.getAdminHealth(),
          api.getAdminErrors(),
          api.getAdminAudit(),
          api.getAdminStats(),
          api.getAdminFleet(),
          api.getAdminHospitals(),
          api.getAdminUsers(),
        ]);

      if (hReportRes.status === 'fulfilled') setHealth(hReportRes.value);
      if (errListRes.status === 'fulfilled') setErrors(errListRes.value);
      if (auditListRes.status === 'fulfilled') setAuditLogs(auditListRes.value);
      if (sysStatsRes.status === 'fulfilled') setStats(sysStatsRes.value);
      if (fleetListRes.status === 'fulfilled') setFleet(fleetListRes.value);
      if (hospListRes.status === 'fulfilled') setHospitals(hospListRes.value);
      if (userListRes.status === 'fulfilled') setUsers(userListRes.value);

      const allRejected = [
        hReportRes,
        errListRes,
        auditListRes,
        sysStatsRes,
        fleetListRes,
        hospListRes,
      ].every((r) => r.status === 'rejected');

      if (allRejected && hReportRes.status === 'rejected') {
        setApiError((hReportRes.reason as Error)?.message || 'Failed to fetch admin data');
      }
    } catch (err: any) {
      setApiError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();

    socketService.joinAdminRoom();

    const handleSystemError = (newError: SystemErrorRecord) => {
      setErrors((prev) => [newError, ...prev]);
    };

    const handleAuditEvent = (newAudit: AuditLogEntry) => {
      setAuditLogs((prev) => [newAudit, ...prev]);
    };

    socketService.on('SYSTEM_ERROR_LOGGED', handleSystemError);
    socketService.on('AUDIT_EVENT_LOGGED', handleAuditEvent);

    return () => {
      socketService.off('SYSTEM_ERROR_LOGGED', handleSystemError);
      socketService.off('AUDIT_EVENT_LOGGED', handleAuditEvent);
      socketService.leaveRoom('admin-room');
    };
  }, []);

  const handleResolveError = async (errorId: string) => {
    try {
      await api.resolveAdminError(errorId);
      setErrors((prev) =>
        prev.map((e) => (e.id === errorId ? { ...e, resolved: true, resolvedAt: new Date().toISOString() } : e))
      );
    } catch (err: any) {
      setApiError(err.message);
    }
  };

  // User Actions
  const handleToggleUserActivation = async (userId: string, currentStatus: boolean) => {
    setUserActionLoading(userId);
    setApiError(null);
    try {
      await api.activateAdminUser(userId, { isActive: !currentStatus });
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, isActive: !currentStatus } : u))
      );
      setActionSuccess(
        `User ${!currentStatus ? 'approved and activated' : 'deactivated'} successfully.`
      );
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setApiError(err.message || 'Failed to update user status');
    } finally {
      setUserActionLoading(null);
    }
  };

  const handleDeleteUser = async (userId: string, username: string) => {
    if (!window.confirm(`Are you sure you want to permanently revoke and delete account "${username}"?`)) {
      return;
    }
    setUserActionLoading(userId);
    setApiError(null);
    try {
      await api.deleteAdminUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setActionSuccess(`Account "${username}" removed successfully.`);
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setApiError(err.message || 'Failed to delete user');
    } finally {
      setUserActionLoading(null);
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserActionLoading('creating');
    setApiError(null);
    try {
      const res = await api.createAdminUser({
        username: newUser.username.trim(),
        password: newUser.password,
        role: newUser.role,
        email: newUser.email.trim() || undefined,
        phone: newUser.phone.trim() || undefined,
        ambulanceId: newUser.ambulanceId.trim() || undefined,
        hospitalId: newUser.hospitalId.trim() || undefined,
        paramedicId: newUser.paramedicId.trim() || undefined,
        isActive: newUser.isActive,
      });

      if (res.data) {
        setUsers((prev) => [res.data, ...prev]);
      } else {
        await fetchAdminData();
      }

      setShowCreateModal(false);
      setNewUser({
        username: '',
        password: '',
        role: 'DISPATCHER',
        email: '',
        phone: '',
        ambulanceId: '',
        hospitalId: '',
        paramedicId: '',
        isActive: true,
      });
      setActionSuccess(`Staff account "${newUser.username}" provisioned successfully.`);
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setApiError(err.message || 'Failed to create user');
    } finally {
      setUserActionLoading(null);
    }
  };

  const pendingUsersCount = users.filter((u) => !u.isActive).length;
  const filteredUsers = users.filter((u) => {
    if (userFilter === 'PENDING') return !u.isActive;
    if (userFilter === 'ACTIVE') return u.isActive;
    return true;
  });

  return (
    <div className="app-view" style={{ padding: '1.5rem 1rem' }}>
      {/* Title Bar */}
      <div className="app-title-bar" style={{ marginBottom: '1rem', paddingBottom: '0.875rem' }}>
        <div className="app-title-info">
          <h1 style={{ fontSize: '1.35rem' }}>
            <ShieldAlert style={{ color: 'var(--accent-amber)' }} size={22} /> Admin Operations & Telemetry
          </h1>
          <p style={{ fontSize: '0.78rem', fontFamily: 'var(--font-mono)', marginTop: '0.2rem' }}>
            Internal Deterministic Engine Health · RBAC Directory · Audit Log Stream
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          <button className="btn btn-secondary" onClick={fetchAdminData} disabled={loading} style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem' }}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '0.5rem',
          borderBottom: '1px solid var(--border-color)',
          marginBottom: '1.5rem',
          paddingBottom: '0.25rem',
        }}
      >
        <button
          onClick={() => setActiveTab('TELEMETRY')}
          className={`btn ${activeTab === 'TELEMETRY' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}
        >
          <Activity size={16} /> Platform Telemetry & Logs
        </button>
        <button
          onClick={() => setActiveTab('USERS')}
          className={`btn ${activeTab === 'USERS' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}
        >
          <Users size={16} /> Personnel & Access Control
          {pendingUsersCount > 0 && (
            <span
              style={{
                backgroundColor: 'var(--accent-amber)',
                color: '#000000',
                padding: '0.1rem 0.45rem',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.7rem',
                fontWeight: 800,
              }}
            >
              {pendingUsersCount} PENDING
            </span>
          )}
        </button>
      </div>

      {/* Alerts */}
      {apiError && (
        <div
          className="card"
          style={{
            backgroundColor: 'var(--accent-red-bg)',
            borderColor: 'var(--accent-red)',
            marginBottom: '1.5rem',
            padding: '1rem',
          }}
        >
          <div style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
            <strong>Admin Action Error:</strong> {apiError}
          </div>
        </div>
      )}

      {actionSuccess && (
        <div
          className="card"
          style={{
            backgroundColor: 'var(--accent-green-bg)',
            borderColor: 'var(--accent-green)',
            marginBottom: '1.5rem',
            padding: '1rem',
          }}
        >
          <div style={{ color: 'var(--accent-green)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Check size={18} /> {actionSuccess}
          </div>
        </div>
      )}

      {/* TAB 1: TELEMETRY & HEALTH */}
      {activeTab === 'TELEMETRY' && (
        <>
          {/* Operational Stats Summary */}
          {stats && (
            <div className="grid-3" style={{ marginBottom: '1.5rem', gap: '1rem' }}>
              <div className="card" style={{ padding: '1rem', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>ACTIVE EMERGENCIES</div>
                <div style={{ fontSize: '1.75rem', fontWeight: '800', color: 'var(--accent-red)' }}>
                  {stats.activeIncidents ?? 0}
                </div>
              </div>
              <div className="card" style={{ padding: '1rem', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>AVAILABLE AMBULANCES</div>
                <div style={{ fontSize: '1.75rem', fontWeight: '800', color: 'var(--accent-blue)' }}>
                  {stats.availableAmbulances ?? 0}
                </div>
              </div>
              <div className="card" style={{ padding: '1rem', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>TOTAL AVAILABLE ER BEDS</div>
                <div style={{ fontSize: '1.75rem', fontWeight: '800', color: 'var(--accent-green)' }}>
                  {stats.availableEmergencyBeds ?? stats.totalEmergencyBeds ?? 0}
                </div>
              </div>
            </div>
          )}

          {/* Infrastructure Component Status Grid */}
          {health && (
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <div className="card-title" style={{ marginBottom: '1.25rem' }}>
                <span>System Infrastructure Component Status</span>
                <span
                  className={`badge badge-${health.overallStatus === 'HEALTHY' ? 'green' : 'amber'}`}
                  style={{ padding: '0.35rem 0.75rem', fontWeight: '700' }}
                >
                  OVERALL STATUS: {health.overallStatus}
                </span>
              </div>

              <div className="grid-3" style={{ gap: '1rem' }}>
                {Object.entries(health.components).map(([name, comp]) => (
                  <div
                    key={name}
                    style={{
                      padding: '1rem',
                      backgroundColor: 'var(--bg-primary)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '0.5rem',
                      }}
                    >
                      <strong
                        style={{
                          textTransform: 'capitalize',
                          fontSize: '0.95rem',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {name === 'aiService' ? 'Optional External LLM' : name}
                      </strong>
                      <span
                        className={`badge badge-${comp.status === 'HEALTHY' ? 'green' : comp.status === 'NOT_CONFIGURED' ? 'gray' : 'red'}`}
                      >
                        {comp.status === 'NOT_CONFIGURED' ? 'OPTIONAL OFF' : comp.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {name === 'aiService' && comp.status === 'NOT_CONFIGURED'
                        ? 'Disabled by design. Core triage, CV vision, NLP, dedup & routing run on internal deterministic engines.'
                        : comp.message}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Central Errors & Audit Trail Grid */}
          <div className="grid-2" style={{ marginBottom: '1.5rem', gap: '1.5rem' }}>
            {/* Real Central System Error Stream */}
            <div
              className="card"
              style={{
                borderColor: errors.some((e) => !e.resolved) ? 'var(--accent-red)' : 'var(--border-color)',
              }}
            >
              <div className="card-title" style={{ marginBottom: '1.25rem' }}>
                <span style={{ color: 'var(--accent-red)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <AlertOctagon size={20} /> Central System Error Stream
                </span>
                <span className="badge badge-red">
                  {errors.filter((e) => !e.resolved).length} Unresolved
                </span>
              </div>

              {errors.length === 0 ? (
                <div className="empty-state" style={{ padding: '3.5rem 1rem' }}>
                  <CheckCircle2 className="empty-state-icon" color="var(--accent-green)" />
                  <div className="empty-state-title">Zero Active Errors</div>
                  <div className="empty-state-desc">
                    All platform operational components and backend microservices are healthy
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.875rem',
                    maxHeight: '420px',
                    overflowY: 'auto',
                  }}
                >
                  {errors.map((err) => (
                    <div
                      key={err.id}
                      style={{
                        padding: '1rem',
                        backgroundColor: 'var(--bg-primary)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid',
                        borderColor: err.resolved ? 'var(--border-color)' : 'var(--accent-red)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: '0.5rem',
                        }}
                      >
                        <span className="badge badge-red">
                          [{err.severity}] {err.source}
                        </span>
                        {err.resolved ? (
                          <span className="badge badge-green">RESOLVED</span>
                        ) : (
                          <button
                            className="btn btn-secondary"
                            onClick={() => handleResolveError(err.id)}
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', fontWeight: '700' }}
                          >
                            Mark Resolved
                          </button>
                        )}
                      </div>
                      <div style={{ fontWeight: '700', fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                        {err.message}
                      </div>
                      <div
                        style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}
                      >
                        ID: {err.id} | Service: {err.service} ({err.operation}) |{' '}
                        {new Date(err.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Global Operational Audit Trail */}
            <div className="card">
              <div className="card-title" style={{ marginBottom: '1.25rem' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileText color="var(--accent-blue)" size={20} /> Platform Audit Trail Stream
                </span>
                <span className="badge badge-blue">{auditLogs.length} Logged Events</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                  maxHeight: '420px',
                  overflowY: 'auto',
                }}
              >
                {auditLogs.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      padding: '0.875rem',
                      backgroundColor: 'var(--bg-primary)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      fontSize: '0.825rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <strong style={{ color: 'var(--accent-blue)' }}>{entry.who}</strong>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{entry.what}</div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: '0.35rem', fontSize: '0.75rem' }}>
                      Source: {entry.source} | Action: {entry.action}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Fleet & Hospital Summaries */}
          <div className="grid-2" style={{ gap: '1.5rem' }}>
            <div className="card">
              <div className="card-title" style={{ marginBottom: '1rem' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Truck color="var(--accent-blue)" size={20} /> Fleet Network Status
                </span>
                <span className="badge badge-blue">{fleet.length} Units</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  maxHeight: '200px',
                  overflowY: 'auto',
                }}
              >
                {fleet.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.625rem 0.875rem',
                      backgroundColor: 'var(--bg-primary)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div>
                      <strong>{a.vehicleNumber}</strong> ({a.driverName})
                    </div>
                    <span className={`badge badge-${a.status === 'AVAILABLE' ? 'green' : 'blue'}`}>
                      {a.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-title" style={{ marginBottom: '1rem' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Building2 color="var(--accent-green)" size={20} /> Hospital Network Status
                </span>
                <span className="badge badge-green">{hospitals.length} Facilities</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  maxHeight: '200px',
                  overflowY: 'auto',
                }}
              >
                {hospitals.map((h) => (
                  <div
                    key={h.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.625rem 0.875rem',
                      backgroundColor: 'var(--bg-primary)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div>
                      <strong>{h.name}</strong>
                    </div>
                    <div>
                      <span className="badge badge-green">{h.capacity.availableEmergencyBeds} ER Beds</span>
                      <span className="badge badge-amber" style={{ marginLeft: '0.375rem' }}>
                        {h.capacity.availableICUBeds} ICU Beds
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: PERSONNEL & ACCESS CONTROL */}
      {activeTab === 'USERS' && (
        <div className="card">
          {/* Header Controls */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '1rem',
              marginBottom: '1.5rem',
              borderBottom: '1px solid var(--border-color)',
              paddingBottom: '1rem',
            }}
          >
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                Platform Personnel Directory & Access Control
              </h2>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0' }}>
                Manage staff credentials, activate newly registered responder accounts, and control operational roles.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'var(--bg-secondary)', padding: '0.25rem', borderRadius: 'var(--radius-sm)' }}>
                <button
                  className={`btn ${userFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                  onClick={() => setUserFilter('ALL')}
                >
                  All ({users.length})
                </button>
                <button
                  className={`btn ${userFilter === 'PENDING' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem', color: pendingUsersCount > 0 ? 'var(--accent-amber)' : undefined }}
                  onClick={() => setUserFilter('PENDING')}
                >
                  <Clock size={12} /> Pending Approval ({pendingUsersCount})
                </button>
                <button
                  className={`btn ${userFilter === 'ACTIVE' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                  onClick={() => setUserFilter('ACTIVE')}
                >
                  <Check size={12} /> Active ({users.filter((u) => u.isActive).length})
                </button>
              </div>

              <button
                className="btn btn-primary"
                onClick={() => setShowCreateModal(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
              >
                <UserPlus size={16} /> Provision Staff Member
              </button>
            </div>
          </div>

          {/* Pending Banner Alert if any pending users */}
          {pendingUsersCount > 0 && userFilter !== 'PENDING' && (
            <div
              style={{
                backgroundColor: 'rgba(217, 119, 6, 0.1)',
                border: '1px solid var(--accent-amber)',
                borderRadius: 'var(--radius-md)',
                padding: '0.75rem 1rem',
                marginBottom: '1.25rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', color: 'var(--accent-amber)' }}>
                <Clock size={18} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                  {pendingUsersCount} newly registered staff member{pendingUsersCount > 1 ? 's are' : ' is'} awaiting administrator verification and activation.
                </span>
              </div>
              <button
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', borderColor: 'var(--accent-amber)', color: 'var(--accent-amber)' }}
                onClick={() => setUserFilter('PENDING')}
              >
                View Pending Accounts
              </button>
            </div>
          )}

          {/* Users Table */}
          {filteredUsers.length === 0 ? (
            <div className="empty-state" style={{ padding: '3rem 1rem' }}>
              <Users className="empty-state-icon" />
              <div className="empty-state-title">No Personnel Accounts Found</div>
              <div className="empty-state-desc">
                {userFilter === 'PENDING'
                  ? 'All registered staff accounts have been verified and activated.'
                  : 'No accounts match the current filter selection.'}
              </div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '0.75rem 0.5rem' }}>Username / ID</th>
                    <th style={{ padding: '0.75rem 0.5rem' }}>Role Designation</th>
                    <th style={{ padding: '0.75rem 0.5rem' }}>Associated Resource</th>
                    <th style={{ padding: '0.75rem 0.5rem' }}>Contact Info</th>
                    <th style={{ padding: '0.75rem 0.5rem' }}>Account Status</th>
                    <th style={{ padding: '0.75rem 0.5rem', textAlign: 'right' }}>Administrative Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const isPending = !u.isActive;
                    const roleColor =
                      u.role === 'ADMIN'
                        ? 'amber'
                        : u.role === 'DISPATCHER'
                        ? 'red'
                        : u.role === 'AMBULANCE_DRIVER'
                        ? 'blue'
                        : u.role === 'PARAMEDIC'
                        ? 'purple'
                        : 'green';

                    return (
                      <tr
                        key={u.id}
                        style={{
                          borderBottom: '1px solid var(--border-color)',
                          backgroundColor: isPending ? 'rgba(217, 119, 6, 0.04)' : undefined,
                        }}
                      >
                        <td style={{ padding: '0.85rem 0.5rem' }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{u.username}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>ID: {u.id}</div>
                        </td>
                        <td style={{ padding: '0.85rem 0.5rem' }}>
                          <StatusBadge variant={roleColor} label={u.role} />
                        </td>
                        <td style={{ padding: '0.85rem 0.5rem' }}>
                          {u.ambulanceId ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--accent-blue)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Truck size={13} /> Unit: {u.ambulanceId}
                            </span>
                          ) : u.hospitalId ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--accent-green)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Building2 size={13} /> Hosp: {u.hospitalId}
                            </span>
                          ) : u.paramedicId ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--accent-purple)' }}>
                              Para: {u.paramedicId}
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>&mdash;</span>
                          )}
                        </td>
                        <td style={{ padding: '0.85rem 0.5rem' }}>
                          <div style={{ color: 'var(--text-secondary)' }}>{u.email || '—'}</div>
                          {u.phone && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{u.phone}</div>}
                        </td>
                        <td style={{ padding: '0.85rem 0.5rem' }}>
                          {u.isActive ? (
                            <StatusBadge variant="green" label="Active / Cleared" pulse />
                          ) : (
                            <StatusBadge variant="amber" label="Pending Approval" />
                          )}
                        </td>
                        <td style={{ padding: '0.85rem 0.5rem', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                            {isPending ? (
                              <button
                                className="btn btn-success"
                                style={{
                                  padding: '0.35rem 0.75rem',
                                  fontSize: '0.75rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  fontWeight: 700,
                                }}
                                disabled={userActionLoading === u.id}
                                onClick={() => handleToggleUserActivation(u.id, u.isActive)}
                              >
                                <UserCheck size={14} /> Approve & Activate
                              </button>
                            ) : (
                              <button
                                className="btn btn-secondary"
                                style={{
                                  padding: '0.35rem 0.65rem',
                                  fontSize: '0.75rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                }}
                                disabled={userActionLoading === u.id}
                                onClick={() => handleToggleUserActivation(u.id, u.isActive)}
                                title="Temporarily suspend account access"
                              >
                                <UserX size={14} /> Deactivate
                              </button>
                            )}

                            {u.role !== 'ADMIN' && (
                              <button
                                className="btn btn-danger"
                                style={{
                                  padding: '0.35rem 0.5rem',
                                  fontSize: '0.75rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                                disabled={userActionLoading === u.id}
                                onClick={() => handleDeleteUser(u.id, u.username)}
                                title="Revoke and delete account"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Provision Staff Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Provision Authorized Staff Account"
        maxWidth="550px"
      >
        <form onSubmit={handleCreateUserSubmit}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Operational Role *
              </label>
              <select
                className="input"
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                required
              >
                <option value="DISPATCHER">Dispatcher (108 Central Command)</option>
                <option value="AMBULANCE_DRIVER">Ambulance Driver (Field Responder)</option>
                <option value="PARAMEDIC">Paramedic (Clinical Care Team)</option>
                <option value="HOSPITAL">Hospital ER Receiving Staff</option>
                <option value="ADMIN">System Administrator</option>
              </select>
            </div>

            <div className="grid-2" style={{ gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Username / Operational ID *
                </label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. DISP-002, AMB-005"
                  value={newUser.username}
                  onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Temporary Password *
                </label>
                <input
                  type="password"
                  className="input"
                  placeholder="Minimum 8 characters"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid-2" style={{ gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Staff Email
                </label>
                <input
                  type="email"
                  className="input"
                  placeholder="staff@emergency-gov.in"
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Contact Phone
                </label>
                <input
                  type="tel"
                  className="input"
                  placeholder="+91-9876543210"
                  value={newUser.phone}
                  onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                />
              </div>
            </div>

            {/* Role specific resource association */}
            {newUser.role === 'AMBULANCE_DRIVER' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Assigned Ambulance ID / Vehicle Unit
                </label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. AMB-001 or Ambulance UUID"
                  value={newUser.ambulanceId}
                  onChange={(e) => setNewUser({ ...newUser, ambulanceId: e.target.value })}
                />
              </div>
            )}

            {newUser.role === 'HOSPITAL' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Assigned Hospital Facility ID
                </label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. HOSP-001 or Hospital UUID"
                  value={newUser.hospitalId}
                  onChange={(e) => setNewUser({ ...newUser, hospitalId: e.target.value })}
                />
              </div>
            )}

            {newUser.role === 'PARAMEDIC' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Assigned Paramedic Unit ID
                </label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. PARA-001 or Paramedic UUID"
                  value={newUser.paramedicId}
                  onChange={(e) => setNewUser({ ...newUser, paramedicId: e.target.value })}
                />
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
              <input
                type="checkbox"
                id="activateAccount"
                checked={newUser.isActive}
                onChange={(e) => setNewUser({ ...newUser, isActive: e.target.checked })}
              />
              <label htmlFor="activateAccount" style={{ fontSize: '0.85rem', color: 'var(--text-primary)', cursor: 'pointer' }}>
                Activate account immediately upon provisioning (ready for dispatch duty)
              </label>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                marginTop: '1.25rem',
                borderTop: '1px solid var(--border-color)',
                paddingTop: '1rem',
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCreateModal(false)}
                disabled={userActionLoading === 'creating'}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={userActionLoading === 'creating'}
              >
                {userActionLoading === 'creating' ? 'Provisioning...' : 'Provision Staff Account'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
