import React, { useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Eye,
  EyeOff,
  UserPlus,
  Shield,
  ArrowLeft,
  Search,
} from 'lucide-react';

type AccountMode = 'CITIZEN' | 'STAFF';

const BLOOD_GROUPS = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

const passwordScore = (pw: string): { score: number; label: string; color: string } => {
  if (!pw) return { score: 0, label: '', color: '#1E2633' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', color: '#EF4444' };
  if (score === 2) return { score: 2, label: 'Good', color: '#F59E0B' };
  return { score: 3, label: 'Strong', color: '#10B981' };
};

export const RegisterApp: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AccountMode>('CITIZEN');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'DISPATCHER' | 'AMBULANCE_DRIVER' | 'PARAMEDIC' | 'HOSPITAL'>('PARAMEDIC');
  const [bloodGroup, setBloodGroup] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [abhaId, setAbhaId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Real South India Hospital / 108 Ambulance picker for EMS Staff
  const [unitQuery, setUnitQuery] = useState('');
  const [unitResults, setUnitResults] = useState<any[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<{ id: string; label: string } | null>(null);
  const [unitLoading, setUnitLoading] = useState(false);
  const [showUnits, setShowUnits] = useState(false);
  const searchTimerRef = useRef<any>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingStaff, setPendingStaff] = useState<any | null>(null);

  const unitType: 'hospital' | 'ambulance' = role === 'AMBULANCE_DRIVER' ? 'ambulance' : 'hospital';
  const showUnitPicker = role === 'HOSPITAL' || role === 'AMBULANCE_DRIVER';
  const strength = passwordScore(password);

  const handleUnitSearch = (q: string) => {
    setUnitQuery(q);
    setSelectedUnit(null);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (q.trim().length < 2) {
      setUnitResults([]);
      setShowUnits(false);
      return;
    }
    searchTimerRef.current = setTimeout(async () => {
      setUnitLoading(true);
      try {
        const list = await api.searchAuthUnits(q.trim(), unitType);
        setUnitResults(Array.isArray(list) ? list : []);
        setShowUnits(true);
      } catch {
        setUnitResults([]);
      } finally {
        setUnitLoading(false);
      }
    }, 280);
  };

  const switchMode = (next: AccountMode) => {
    setMode(next);
    setError(null);
    setUnitQuery('');
    setUnitResults([]);
    setSelectedUnit(null);
    setShowUnits(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include both letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'CITIZEN') {
        if (!email.trim() && !phone.trim()) {
          setError('Provide an email address or +91 mobile number.');
          setLoading(false);
          return;
        }
        const res = await api.register({
          role: 'CITIZEN',
          fullName: fullName.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          bloodGroup: bloodGroup || undefined,
          emergencyContact: emergencyContact.trim() || undefined,
          abhaId: abhaId.trim() || undefined,
          password,
        });
        if (res.token && res.user) {
          login(res.user, res.token, res.refreshToken);
          navigate('/sos');
          return;
        }
        setError('Account created. Please sign in.');
      } else {
        if (!username.trim()) {
          setError('Enter an Operator ID / Username (3–50 chars, letters/numbers/_/-).');
          setLoading(false);
          return;
        }
        if (!termsAccepted) {
          setError('Confirm operational compliance policy before submitting.');
          setLoading(false);
          return;
        }
        const res = await api.register({
          role,
          username: username.trim(),
          fullName: fullName.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          hospitalId: role === 'HOSPITAL' ? selectedUnit?.id : undefined,
          ambulanceId: role === 'AMBULANCE_DRIVER' ? selectedUnit?.id : undefined,
          password,
        });
        setPendingStaff(res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Registration failed. Review your details and try again.');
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
          maxWidth: '500px',
          width: '100%',
          padding: '1.75rem',
          backgroundColor: '#12161F',
          border: '1px solid #1E2633',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.15rem' }}>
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
              <div style={{ fontSize: '1.02rem', fontWeight: 800, lineHeight: 1.1 }}>EVAKUATOR</div>
              <div style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                CREATE SECURE ACCOUNT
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
            marginBottom: '1rem',
          }}
        >
          <Link
            to="/login"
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
            Sign In
          </Link>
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
            Create Account
          </div>
        </div>

        {pendingStaff ? (
          <div style={{ padding: '0.75rem 0', textAlign: 'center' }}>
            <CheckCircle size={38} color="var(--accent-green)" style={{ marginBottom: '0.75rem' }} />
            <h2 style={{ fontSize: '1.12rem', fontWeight: 700, marginBottom: '0.45rem' }}>
              Staff Registration Pending Approval
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '1.25rem' }}>
              Operator ID <strong style={{ fontFamily: 'var(--font-mono)' }}>{pendingStaff.username}</strong> ({pendingStaff.role.replace('_', ' ')})
              has been recorded in restricted pending status. An administrator must verify and activate your account before CAD sign-in.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => navigate('/login')} className="btn btn-primary" style={{ flex: 1 }}>
                Go to Sign In
              </button>
              <Link to="/" className="btn btn-secondary" style={{ flex: 1 }}>
                Return Home
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Account Mode Toggle: Citizen vs EMS Staff */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '1rem' }}>
              <button
                type="button"
                onClick={() => switchMode('CITIZEN')}
                style={{
                  padding: '0.58rem 0.65rem',
                  borderRadius: '4px',
                  border: `1px solid ${mode === 'CITIZEN' ? 'var(--accent-blue)' : '#1E2633'}`,
                  backgroundColor: mode === 'CITIZEN' ? 'var(--accent-blue-bg)' : '#0B0E14',
                  color: mode === 'CITIZEN' ? '#93C5FD' : 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  fontWeight: mode === 'CITIZEN' ? 700 : 500,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                }}
              >
                <UserPlus size={14} /> Citizen Account
              </button>
              <button
                type="button"
                onClick={() => switchMode('STAFF')}
                style={{
                  padding: '0.58rem 0.65rem',
                  borderRadius: '4px',
                  border: `1px solid ${mode === 'STAFF' ? 'var(--accent-amber)' : '#1E2633'}`,
                  backgroundColor: mode === 'STAFF' ? 'var(--accent-amber-bg)' : '#0B0E14',
                  color: mode === 'STAFF' ? '#FCD34D' : 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  fontWeight: mode === 'STAFF' ? 700 : 500,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                }}
              >
                <Shield size={14} /> EMS Staff
              </button>
            </div>

            {mode === 'STAFF' && (
              <div
                style={{
                  backgroundColor: 'var(--accent-amber-bg)',
                  border: '1px solid rgba(245,158,11,0.35)',
                  borderRadius: '4px',
                  padding: '0.5rem 0.7rem',
                  marginBottom: '0.9rem',
                  fontSize: '0.73rem',
                  color: '#FCD34D',
                  lineHeight: 1.4,
                }}
              >
                Staff accounts start in <strong>pending admin approval</strong> status. Admin accounts cannot be self-registered.
              </div>
            )}

            {error && (
              <div
                role="alert"
                style={{
                  backgroundColor: 'var(--accent-red-bg)',
                  border: '1px solid var(--accent-red)',
                  borderRadius: '4px',
                  padding: '0.55rem 0.75rem',
                  marginBottom: '0.9rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: '0.78rem',
                  color: '#FCA5A5',
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} /> <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="fullName" className="form-label" style={{ fontSize: '0.75rem' }}>Full Name</label>
                <input
                  id="fullName"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={mode === 'CITIZEN' ? 'Your full name' : 'Officer / Clinician name'}
                  style={{ padding: '0.56rem 0.7rem', fontSize: '0.84rem' }}
                  required
                />
              </div>

              {mode === 'STAFF' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="username" className="form-label" style={{ fontSize: '0.75rem' }}>Operator ID / Username</label>
                    <input
                      id="username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="para_arjun"
                      style={{ padding: '0.56rem 0.7rem', fontSize: '0.84rem', fontFamily: 'var(--font-mono)' }}
                      required
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label htmlFor="role" className="form-label" style={{ fontSize: '0.75rem' }}>Operational Role</label>
                    <select
                      id="role"
                      value={role}
                      onChange={(e) => {
                        setRole(e.target.value as any);
                        setUnitQuery('');
                        setUnitResults([]);
                        setSelectedUnit(null);
                      }}
                      style={{ padding: '0.56rem 0.65rem', fontSize: '0.84rem' }}
                    >
                      <option value="PARAMEDIC">Paramedic</option>
                      <option value="AMBULANCE_DRIVER">Ambulance Driver</option>
                      <option value="DISPATCHER">108 Dispatcher</option>
                      <option value="HOSPITAL">Hospital ER</option>
                    </select>
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.6rem' }}>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                  <label htmlFor="email" className="form-label" style={{ fontSize: '0.75rem' }}>
                    {mode === 'CITIZEN' ? 'Email Address' : 'Official Email'}
                  </label>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={mode === 'CITIZEN' ? 'you@example.com' : 'name@ems.gov.in'}
                    style={{ width: '100%', minWidth: 0, padding: '0.56rem 0.7rem', fontSize: '0.84rem' }}
                    required={mode === 'STAFF'}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                  <label htmlFor="phone" className="form-label" style={{ fontSize: '0.75rem' }}>Mobile (+91)</label>
                  <input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    style={{ width: '100%', minWidth: 0, padding: '0.56rem 0.7rem', fontSize: '0.84rem', fontFamily: 'var(--font-mono)' }}
                    required={mode === 'STAFF'}
                  />
                </div>
              </div>

              {/* Searchable South India Hospital / 108 Ambulance Unit selector */}
              {mode === 'STAFF' && showUnitPicker && (
                <div className="form-group" style={{ marginBottom: 0, position: 'relative' }}>
                  <label htmlFor="unitSearch" className="form-label" style={{ fontSize: '0.75rem' }}>
                    {role === 'HOSPITAL'
                      ? 'Assigned Hospital (Search 20,481 real OSM hospitals)'
                      : 'Assigned 108 Unit (Search 626 real fleet vehicles)'}
                  </label>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      id="unitSearch"
                      type="text"
                      value={unitQuery}
                      onChange={(e) => handleUnitSearch(e.target.value)}
                      onFocus={() => unitResults.length > 0 && setShowUnits(true)}
                      placeholder={role === 'HOSPITAL' ? 'Search Apollo, Gandhi, KIMS...' : 'Search TS-09, KA-01, TN-01...'}
                      style={{ width: '100%', padding: '0.56rem 0.7rem 0.56rem 2rem', fontSize: '0.82rem' }}
                      autoComplete="off"
                    />
                  </div>
                  {selectedUnit && (
                    <div style={{ fontSize: '0.7rem', color: '#6EE7B7', fontFamily: 'var(--font-mono)', marginTop: '0.25rem' }}>
                      LINKED: {selectedUnit.label}
                    </div>
                  )}
                  {unitLoading && (
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>Searching PostGIS registry...</div>
                  )}
                  {showUnits && unitResults.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        zIndex: 50,
                        backgroundColor: '#12161F',
                        border: '1px solid #2E3A4D',
                        borderRadius: '4px',
                        maxHeight: '185px',
                        overflowY: 'auto',
                        marginTop: '0.2rem',
                        boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                      }}
                    >
                      {unitResults.map((u) => {
                        const label = role === 'HOSPITAL'
                          ? `${u.name}${u.address ? ` — ${u.address}` : ''}`
                          : `${u.vehicleNumber} (${u.fleetTier})`;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedUnit({ id: u.id, label });
                              setUnitQuery(role === 'HOSPITAL' ? u.name : u.vehicleNumber);
                              setShowUnits(false);
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '0.48rem 0.7rem',
                              borderBottom: '1px solid #1E2633',
                              fontSize: '0.78rem',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {mode === 'CITIZEN' && (
                <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr) minmax(0, 1fr)', gap: '0.55rem' }}>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                    <label htmlFor="bloodGroup" className="form-label" style={{ fontSize: '0.72rem' }}>Blood Group</label>
                    <select
                      id="bloodGroup"
                      value={bloodGroup}
                      onChange={(e) => setBloodGroup(e.target.value)}
                      style={{ width: '100%', padding: '0.54rem 0.45rem', fontSize: '0.82rem' }}
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg || 'none'} value={bg}>{bg || 'Optional'}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                    <label htmlFor="emergencyContact" className="form-label" style={{ fontSize: '0.72rem' }}>Emergency Contact</label>
                    <input
                      id="emergencyContact"
                      type="text"
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      placeholder="Family phone"
                      style={{ width: '100%', minWidth: 0, padding: '0.54rem 0.65rem', fontSize: '0.8rem' }}
                    />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                    <label htmlFor="abhaId" className="form-label" style={{ fontSize: '0.72rem' }}>ABHA ID</label>
                    <input
                      id="abhaId"
                      type="text"
                      value={abhaId}
                      onChange={(e) => setAbhaId(e.target.value)}
                      placeholder="Optional"
                      style={{ width: '100%', minWidth: 0, padding: '0.54rem 0.65rem', fontSize: '0.8rem', fontFamily: 'var(--font-mono)' }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.6rem' }}>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                  <label htmlFor="password" className="form-label" style={{ fontSize: '0.75rem' }}>Password</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="8+ chars, letter & number"
                      style={{ width: '100%', padding: '0.56rem 2rem 0.56rem 0.7rem', fontSize: '0.82rem' }}
                      autoComplete="new-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{
                        position: 'absolute',
                        right: '0.55rem',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--text-muted)',
                      }}
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  {strength.label && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.25rem' }}>
                      <div style={{ flex: 1, height: '3px', backgroundColor: '#1E2633', borderRadius: '2px', overflow: 'hidden' }}>
                        <div style={{ width: `${(strength.score / 3) * 100}%`, height: '100%', backgroundColor: strength.color }} />
                      </div>
                      <span style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)', color: strength.color }}>{strength.label}</span>
                    </div>
                  )}
                </div>

                <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
                  <label htmlFor="confirmPassword" className="form-label" style={{ fontSize: '0.75rem' }}>Confirm Password</label>
                  <input
                    id="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    style={{ width: '100%', minWidth: 0, padding: '0.56rem 0.7rem', fontSize: '0.82rem' }}
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>

              {mode === 'STAFF' && (
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', fontSize: '0.74rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    style={{ width: 'auto', marginTop: '2px' }}
                    required
                  />
                  <span>I verify these EMS credentials are accurate and subject to administrator approval and audit logging.</span>
                </label>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading}
                style={{ width: '100%', padding: '0.68rem', fontWeight: 700, marginTop: '0.15rem' }}
              >
                {loading
                  ? 'Creating Account...'
                  : mode === 'CITIZEN'
                    ? 'Create Citizen Account'
                    : 'Submit Staff Access Request'}
              </button>
            </form>

            <div
              style={{
                marginTop: '1.1rem',
                paddingTop: '0.85rem',
                borderTop: '1px solid #1E2633',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
              }}
            >
              <Link to="/sos" style={{ color: 'var(--accent-red)', fontWeight: 700 }}>
                Emergency SOS (No Login)
              </Link>
              <Link to="/login" style={{ color: 'var(--accent-blue)' }}>
                Already have an account?
              </Link>
            </div>
          </>
        )}
      </div>

      <div style={{ marginTop: '0.8rem', fontSize: '0.67rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', textAlign: 'center' }}>
        Citizen medical/ABHA fields are private &amp; strictly isolated behind JWT ownership checks
      </div>
    </div>
  );
};
