import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { EmergencyIncident, ParamedicReport, Patient, TriageLevel } from '../types';
import { api } from '../services/api';
import { socketService } from '../services/socket';
import { offlineQueue } from '../services/offlineQueue';
import { VoiceCaptureManager, type VoiceCaptureStatus, type SpeechLang } from '../utils/speechCapture';
import { Activity, Stethoscope, Mic, MicOff, Cpu, Send, CheckCircle2, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

export const ParamedicTeamApp: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramIncidentId = searchParams.get('incidentId');

  const [incidentId, setIncidentId] = useState(paramIncidentId || '');
  const [incident, setIncident] = useState<EmergencyIncident | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [report, setReport] = useState<ParamedicReport | null>(null);
  const [activeIncidents, setActiveIncidents] = useState<EmergencyIncident[]>([]);

  // Form State
  const [conditionSummary, setConditionSummary] = useState('');
  const [triageLevel, setTriageLevel] = useState<TriageLevel>('IMMEDIATE_RED');
  const [heartRate, setHeartRate] = useState('95');
  const [bpSystolic, setBpSystolic] = useState('120');
  const [bpDiastolic, setBpDiastolic] = useState('80');
  const [spo2, setSpo2] = useState('98');
  const [gcs, setGcs] = useState('15');
  const [audioUrl, setAudioUrl] = useState('');
  
  const [voiceLang, setVoiceLang] = useState<SpeechLang>('en-IN');
  const [voiceStatus, setVoiceStatus] = useState<VoiceCaptureStatus>('idle');
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);
  const [interimText, setInterimText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const voiceMgrRef = React.useRef<VoiceCaptureManager | null>(null);
  const summaryRef = React.useRef('');
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [clinicalScore, setClinicalScore] = useState<any>(null);
  const [preauthScheme, setPreauthScheme] = useState<'PM_RAHAT' | 'AAROGYASRI' | 'ABHA'>('PM_RAHAT');
  const [preauthResult, setPreauthResult] = useState<any>(null);
  const [sbarResult, setSbarResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isRecording = voiceStatus === 'listening' || voiceStatus === 'fallback-recording' || voiceStatus === 'requesting-mic';

  useEffect(() => {
    summaryRef.current = conditionSummary;
  }, [conditionSummary]);

  useEffect(() => {
    offlineQueue.pendingCount().then(setPendingOfflineCount).catch(() => {});
    const unsub = offlineQueue.onChange(() => {
      offlineQueue.pendingCount().then(setPendingOfflineCount).catch(() => {});
    });
    return () => {
      unsub();
      voiceMgrRef.current?.stop();
    };
  }, []);

  // Sync URL search params
  useEffect(() => {
    const param = searchParams.get('incidentId');
    if (param && param !== incidentId) {
      setIncidentId(param);
    }
  }, [searchParams, incidentId]);

  const fetchIncidentClinicalData = React.useCallback(async (targetId?: string) => {
    const idToFetch = targetId || incidentId;
    if (!idToFetch) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getAssignedParamedicIncident(idToFetch);
      setIncident(data.incident);
      const resolvedPatient = data.patient || (data as any).patients?.[0] || null;
      setPatient(resolvedPatient);

      if (data.report) {
        setReport(data.report);
        setConditionSummary(data.report.patientConditionSummary);
        setTriageLevel(data.report.triageLevel);
        if (data.report.vitals) {
          if (data.report.vitals.heartRate) setHeartRate(String(data.report.vitals.heartRate));
          if (data.report.vitals.bloodPressureSystolic) setBpSystolic(String(data.report.vitals.bloodPressureSystolic));
          if (data.report.vitals.bloodPressureDiastolic) setBpDiastolic(String(data.report.vitals.bloodPressureDiastolic));
          if (data.report.vitals.oxygenSaturation) setSpo2(String(data.report.vitals.oxygenSaturation));
          if (data.report.vitals.glasgowComaScale) setGcs(String(data.report.vitals.glasgowComaScale));
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [incidentId]);

  // Discover active operational incidents on initial mount or refresh
  const discoverActiveIncident = React.useCallback(async () => {
    try {
      const activeList = await api.listActiveIncidents();
      setActiveIncidents(activeList);

      // Auto-load the active incident assigned to PARAMEDIC_UNIT_1 when none is in URL
      if (!paramIncidentId && !incidentId && activeList.length > 0) {
        const assigned = activeList.find((i: any) => i.assignedParamedicId === 'PARAMEDIC_UNIT_1') || activeList[0];
        setIncidentId(assigned.id);
        setSearchParams({ incidentId: assigned.id });
        await fetchIncidentClinicalData(assigned.id);
      }
    } catch (err: any) {
      console.warn('[PARAMEDIC_DISCOVERY] Could not auto-discover active incident:', err.message);
    }
  }, [paramIncidentId, incidentId, setSearchParams, fetchIncidentClinicalData]);

  useEffect(() => {
    discoverActiveIncident();
  }, [discoverActiveIncident]);

  useEffect(() => {
    if (incidentId) {
      fetchIncidentClinicalData(incidentId);
      socketService.joinParamedicRoom(incidentId);
    }

    const handleIncidentCreated = (newInc: EmergencyIncident) => {
      setActiveIncidents((prev) => [newInc, ...prev.filter((i) => i.id !== newInc.id)]);
      setIncidentId((prev) => {
        if (!prev) {
          fetchIncidentClinicalData(newInc.id);
          return newInc.id;
        }
        return prev;
      });
    };

    const handleAutoDispatched = (data: any) => {
      if (data?.incidentId) {
        setIncidentId((prev) => {
          if (!prev) {
            fetchIncidentClinicalData(data.incidentId);
            return data.incidentId;
          }
          return prev;
        });
      }
      discoverActiveIncident();
    };

    const handleAmbulanceAssigned = (data: { incidentId: string }) => {
      if (data?.incidentId) {
        setIncidentId((prev) => {
          if (!prev) {
            fetchIncidentClinicalData(data.incidentId);
            return data.incidentId;
          }
          return prev;
        });
      }
      discoverActiveIncident();
    };

    const handleStatusUpdated = (data: any) => {
      if (data?.incidentId && data.incidentId === incidentId) {
        fetchIncidentClinicalData(incidentId);
      }
    };

    const handleHandoffCompleted = (data: { incidentId: string }) => {
      if (data?.incidentId === incidentId) {
        setIncident((prev) => (prev ? { ...prev, status: 'HANDOFF_COMPLETED' } : null));
      }
      discoverActiveIncident();
    };

    socketService.on('INCIDENT_CREATED', handleIncidentCreated);
    socketService.on('AUTOMATIC_DISPATCH_EXECUTED', handleAutoDispatched);
    socketService.on('AMBULANCE_ASSIGNED', handleAmbulanceAssigned);
    socketService.on('AMBULANCE_STATUS_UPDATED', handleStatusUpdated);
    socketService.on('HANDOFF_COMPLETED', handleHandoffCompleted);

    return () => {
      if (incidentId) socketService.leaveRoom(`paramedic-room:${incidentId}`);
      socketService.off('INCIDENT_CREATED', handleIncidentCreated);
      socketService.off('AUTOMATIC_DISPATCH_EXECUTED', handleAutoDispatched);
      socketService.off('AMBULANCE_ASSIGNED', handleAmbulanceAssigned);
      socketService.off('AMBULANCE_STATUS_UPDATED', handleStatusUpdated);
      socketService.off('HANDOFF_COMPLETED', handleHandoffCompleted);
    };
  }, [incidentId, fetchIncidentClinicalData, discoverActiveIncident]);

  const toggleRecording = async () => {
    if (!voiceMgrRef.current) {
      voiceMgrRef.current = new VoiceCaptureManager();
    }
    if (isRecording) {
      voiceMgrRef.current.stop();
      setVoiceStatus('stopped');
      setVoiceMessage(null);
      setInterimText('');
      setMicLevel(0);
      return;
    }

    setError(null);
    setVoiceMessage(null);
    setInterimText('');

    await voiceMgrRef.current.start(voiceLang, {
      onStatus: (status, msg) => {
        setVoiceStatus(status);
        setVoiceMessage(msg || null);
      },
      onLevel: (lvl) => setMicLevel(lvl),
      onInterim: (text) => setInterimText(text),
      onFinal: async (chunk) => {
        const current = summaryRef.current.trim();
        const next = current ? `${current} ${chunk}` : chunk;
        summaryRef.current = next;
        setConditionSummary(next);
        try {
          const shortLang = voiceLang.split('-')[0];
          const parsed = await api.triageVoice({ transcript: chunk, lang: shortLang });
          if (parsed?.vitals?.systolic_bp) setBpSystolic(String(parsed.vitals.systolic_bp));
          if (parsed?.vitals?.diastolic_bp) setBpDiastolic(String(parsed.vitals.diastolic_bp));
          if (parsed?.vitals?.spo2) setSpo2(String(parsed.vitals.spo2));
          if (parsed?.vitals?.heart_rate) setHeartRate(String(parsed.vitals.heart_rate));
        } catch {
          // Keep dictation responsive even if voice NLP endpoint is unreachable
        }
      },
      onAudioReady: (url) => setAudioUrl(url),
      onError: (_code, msg) => setVoiceMessage(msg),
    });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incidentId) {
      setError('Please enter a valid Incident ID');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    const reportPayload = {
      incidentId,
      patientConditionSummary: conditionSummary,
      triageLevel,
      vitals: {
        heartRate: parseInt(heartRate, 10),
        bloodPressureSystolic: parseInt(bpSystolic, 10),
        bloodPressureDiastolic: parseInt(bpDiastolic, 10),
        oxygenSaturation: parseInt(spo2, 10),
        glasgowComaScale: parseInt(gcs, 10),
        recordedAt: new Date().toISOString(),
      },
      voiceReportAudioUrl: audioUrl,
    };

    try {
      const createdReport = await api.submitClinicalReport(reportPayload);
      setReport(createdReport);
      setSuccessMsg('Clinical report and vitals transmitted to EVAKUATOR Core and Destination ER.');
    } catch (err: any) {
      await offlineQueue.enqueue('/paramedic/report', 'POST', reportPayload);
      setError(`${err.message} — queued safely in IndexedDB outbox for auto-replay.`);
    }
  };

  const handleComputeNews2 = async () => {
    if (!incidentId) return;
    setScoreLoading(true);
    setError(null);
    try {
      const res = await api.clinicalScore({
        incidentId,
        heartRate: parseInt(heartRate, 10) || 80,
        respiratoryRate: 20,
        spo2: parseInt(spo2, 10) || 98,
        systolicBp: parseInt(bpSystolic, 10) || 120,
        diastolicBp: parseInt(bpDiastolic, 10) || 80,
        temperatureCelsius: 37.0,
        gcs: parseInt(gcs, 10) || 15,
        source: 'PARAMEDIC',
      });
      setClinicalScore(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setScoreLoading(false);
    }
  };

  const handleRunPreAuth = async () => {
    if (!incidentId) return;
    setError(null);
    try {
      const res = await api.preauth({ type: preauthScheme, incidentId, amount: 150000 });
      setPreauthResult(res);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateSbar = async () => {
    if (!incidentId) return;
    setError(null);
    try {
      const summary = conditionSummary.trim() || `HR ${heartRate}, SpO2 ${spo2}%, BP ${bpSystolic}/${bpDiastolic}, GCS ${gcs}`;
      const res = await api.sbarCreate({ incidentId, content: summary });
      setSbarResult(res);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="app-view" style={{ padding: '1.25rem 1rem' }}>
      <div className="app-title-bar" style={{ marginBottom: '1rem', paddingBottom: '0.875rem' }}>
        <div className="app-title-info">
          <h1 style={{ fontSize: '1.35rem' }}>
            <Stethoscope style={{ color: 'var(--accent-purple)' }} size={22} /> Paramedic Clinical Console
          </h1>
          <p style={{ fontSize: '0.78rem', fontFamily: 'var(--font-mono)', marginTop: '0.2rem' }}>
            NEWS2 + Shock Index Floor · PM RAHAT Pre-Auth · SHA-256 SBAR Handoff
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.625rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {activeIncidents.length > 0 && (
            <select
              value={incidentId}
              onChange={(e) => {
                const newId = e.target.value;
                setIncidentId(newId);
                setSearchParams({ incidentId: newId });
                if (newId) fetchIncidentClinicalData(newId);
              }}
              style={{ fontWeight: '700', padding: '0.45rem 0.75rem', maxWidth: '240px' }}
            >
              <option value="">-- Active Cases ({activeIncidents.length}) --</option>
              {activeIncidents.map((inc) => (
                <option key={inc.id} value={inc.id}>
                  {inc.id}: {inc.emergencyType} ({inc.status})
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={incidentId}
            onChange={(e) => setIncidentId(e.target.value)}
            placeholder="Incident ID (e.g. INC-...)"
            style={{ width: '225px', fontWeight: '700', fontFamily: 'var(--font-mono)', fontSize: '0.82rem', padding: '0.45rem 0.65rem' }}
          />
          {pendingOfflineCount > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => offlineQueue.replay()}
              style={{ fontSize: '0.72rem', padding: '0.4rem 0.65rem', whiteSpace: 'nowrap' }}
            >
              Sync Queued ({pendingOfflineCount})
            </button>
          )}
          <button className="btn btn-primary" onClick={() => fetchIncidentClinicalData(incidentId)} disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : 'Load Incident'}
          </button>
          <button className="btn btn-secondary" onClick={discoverActiveIncident} disabled={loading} title="Refresh active cases">
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ backgroundColor: 'var(--accent-red-bg)', borderColor: 'var(--accent-red)', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'var(--accent-red)' }}>
            <AlertTriangle size={22} />
            <div><strong>Clinical Error:</strong> {error}</div>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="card" style={{ backgroundColor: 'var(--accent-green-bg)', borderColor: 'var(--accent-green)', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'var(--accent-green)' }}>
            <CheckCircle2 size={22} />
            <div>{successMsg}</div>
          </div>
        </div>
      )}

      {!incident ? (
        <div className="empty-state" style={{ padding: '4rem 1.5rem' }}>
          <Stethoscope className="empty-state-icon" color="var(--text-muted)" />
          <div className="empty-state-title">No Incident Record Loaded</div>
          <div className="empty-state-desc">Waiting for an active emergency dispatch or select an active incident ID above to inspect patient medical data and transmit clinical reports</div>
        </div>
      ) : (
        <div className="grid-2" style={{ gap: '1.5rem' }}>
          {/* Incident & Patient Profile Column */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div className="card-title">
                <span>Assigned Emergency Scene</span>
                <span className="badge badge-blue">ID: {incident.id}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', lineHeight: '1.5' }}>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Type:</strong> <span style={{ marginLeft: '0.35rem' }}>{incident.emergencyType}</span></div>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Priority:</strong> <span className="badge badge-red" style={{ marginLeft: '0.35rem' }}>{incident.priority}</span></div>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Status:</strong> <span className="badge badge-blue" style={{ marginLeft: '0.35rem' }}>{incident.status}</span></div>
                <div><strong style={{ color: 'var(--text-secondary)' }}>Description:</strong> <span style={{ marginLeft: '0.35rem' }}>{incident.description}</span></div>
                {incident.assignedAmbulanceId && (
                  <div><strong style={{ color: 'var(--text-secondary)' }}>Assigned Ambulance:</strong> <span style={{ marginLeft: '0.35rem', fontWeight: '700', color: 'var(--accent-blue)' }}>{incident.assignedAmbulanceId}</span></div>
                )}
                {incident.destinationHospitalId && (
                  <div><strong style={{ color: 'var(--text-secondary)' }}>Destination Hospital:</strong> <span style={{ marginLeft: '0.35rem', fontWeight: '700', color: 'var(--accent-green)' }}>{incident.destinationHospitalId}</span></div>
                )}
                {report && (
                  <div>
                    <strong style={{ color: 'var(--text-secondary)' }}>Clinical Report:</strong>
                    <span className="badge badge-purple" style={{ marginLeft: '0.35rem' }}>
                      Transmitted ({new Date(report.createdAt).toLocaleTimeString()})
                    </span>
                  </div>
                )}
              </div>
            </div>

            {incident.mlTriagePrediction && (
              <div className="card" style={{ borderLeft: '4px solid var(--accent-red)' }}>
                <div className="card-title" style={{ color: 'var(--accent-red)' }}>
                  <Activity size={20} /> ML Triage Severity Prediction
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', lineHeight: '1.5', marginTop: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ color: 'var(--text-secondary)' }}>Recommended Triage:</strong>
                    <span className="badge badge-red">{incident.mlTriagePrediction.severityRecommendation}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ color: 'var(--text-secondary)' }}>Confidence:</strong>
                    <span style={{ fontWeight: '600' }}>{(incident.mlTriagePrediction.confidence * 100).toFixed(1)}%</span>
                  </div>
                  {incident.mlTriagePrediction.safetyEscalation && (
                    <div style={{ color: 'var(--accent-red)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', marginTop: '0.5rem' }}>
                      <AlertTriangle size={16} /> SAFETY ESCALATION TRIGGERED
                    </div>
                  )}
                  {incident.mlTriagePrediction.topFactors && incident.mlTriagePrediction.topFactors.length > 0 && (
                    <div style={{ marginTop: '0.5rem' }}>
                      <strong style={{ color: 'var(--text-secondary)' }}>Key Clinical Factors:</strong>
                      <ul style={{ margin: '0.25rem 0 0 1.25rem', padding: 0, fontSize: '0.85rem' }}>
                        {incident.mlTriagePrediction.topFactors.map((factor: string, i: number) => (
                          <li key={i}>{factor}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <span>Model Version: {incident.mlTriagePrediction.modelVersion || 'v1'}</span>
                    {incident.mlTriagePrediction.generatedAt && <span>Generated: {new Date(incident.mlTriagePrediction.generatedAt).toLocaleString()}</span>}
                    <strong style={{ color: 'var(--text-secondary)', marginTop: '0.3rem' }}>Decision support only. Final triage remains with the qualified paramedic.</strong>
                  </div>
                </div>
              </div>
            )}

            <div className="card">
              <div className="card-title">Patient Medical Profile</div>
              {patient ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', lineHeight: '1.5' }}>
                  <div><strong>Name:</strong> {patient.name || 'Anonymous'}</div>
                  <div><strong>Age / Gender:</strong> {patient.age || 'N/A'} yrs / {patient.gender || 'N/A'}</div>
                  <div><strong>Blood Type:</strong> <span className="badge badge-amber" style={{ marginLeft: '0.35rem' }}>{patient.bloodType || 'Unknown'}</span></div>
                  <div><strong>Known Conditions:</strong> {patient.knownMedicalConditions && patient.knownMedicalConditions.length > 0 ? patient.knownMedicalConditions.join(', ') : 'None recorded'}</div>
                  <div><strong>Allergies:</strong> {patient.allergies && patient.allergies.length > 0 ? patient.allergies.join(', ') : 'None recorded'}</div>
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No pre-existing patient profile linked to this emergency</div>
              )}
            </div>

            {/* Deterministic Clinical Safety, Pre-Auth & SHA-256 SBAR */}
            <div className="card" style={{ borderLeft: '3px solid var(--accent-purple)', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div className="card-title" style={{ marginBottom: 0, color: '#C4B5FD' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Cpu size={17} /> Deterministic Clinical & Handoff Tools
                </span>
                <span className="badge badge-gray" style={{ fontSize: '0.6rem' }}>LOCAL ENGINE</span>
              </div>

              {/* NEWS2 + Shock Index */}
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <button type="button" className="btn btn-secondary" onClick={handleComputeNews2} disabled={scoreLoading} style={{ flex: 1, fontSize: '0.78rem', padding: '0.45rem 0.7rem' }}>
                  {scoreLoading ? <Loader2 size={14} className="spin" /> : <Activity size={14} />}
                  Compute NEWS2 + Shock Index Floor
                </button>
              </div>
              {clinicalScore && (
                <div style={{ padding: '0.55rem 0.7rem', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)', fontSize: '0.76rem', display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
                  <span className={`badge badge-${clinicalScore.critical ? 'red' : clinicalScore.alsRequired ? 'amber' : 'green'}`}>
                    {clinicalScore.floorTier}
                  </span>
                  <span>NEWS2: <strong>{clinicalScore.news2}</strong></span>
                  <span>SI: <strong>{Number(clinicalScore.shockIndex).toFixed(2)}</strong></span>
                  <span>{clinicalScore.mlReachable ? clinicalScore.modelVersion : 'LOCAL_FLOOR'}</span>
                </div>
              )}

              {/* PM RAHAT / Aarogyasri / ABHA Pre-Auth */}
              <div style={{ display: 'flex', gap: '0.45rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.7rem' }}>
                <select value={preauthScheme} onChange={(e) => setPreauthScheme(e.target.value as any)} style={{ flex: 1, padding: '0.4rem 0.55rem', fontSize: '0.78rem' }}>
                  <option value="PM_RAHAT">PM RAHAT (INR 1.5L Trauma)</option>
                  <option value="AAROGYASRI">Aarogyasri</option>
                  <option value="ABHA">ABHA Emergency Profile</option>
                </select>
                <button type="button" className="btn btn-secondary" onClick={handleRunPreAuth} style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem', whiteSpace: 'nowrap' }}>
                  Pre-Auth
                </button>
              </div>
              {preauthResult && (
                <div style={{ fontSize: '0.74rem', fontFamily: 'var(--font-mono)', color: '#6EE7B7' }}>
                  {preauthResult.referenceId} · {preauthResult.status} · Checklist: {(preauthResult.erPrepChecklist || []).join(', ')}
                </div>
              )}

              {/* SHA-256 SBAR */}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <button type="button" className="btn btn-secondary" onClick={handleCreateSbar} style={{ fontSize: '0.78rem', padding: '0.45rem 0.7rem' }}>
                  Sign SHA-256 SBAR Handoff Packet
                </button>
                {sbarResult && (
                  <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                    {sbarResult.id} · SHA-256: <span style={{ color: '#93C5FD' }}>{String(sbarResult.sha256 || '').slice(0, 24)}...</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Clinical Assessment Submission Form */}
          <div className="card">
            <div className="card-title" style={{ marginBottom: '1.25rem' }}>Submit Clinical Assessment</div>
            <form onSubmit={handleSubmitReport}>
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" style={{ fontWeight: '700' }}>Triage Priority Level</label>
                <select value={triageLevel} onChange={(e) => setTriageLevel(e.target.value as TriageLevel)} style={{ fontWeight: '700' }}>
                  <option value="IMMEDIATE_RED">RED - Immediate Life Threat</option>
                  <option value="URGENT_YELLOW">YELLOW - Urgent Care Required</option>
                  <option value="DELAYED_GREEN">GREEN - Delayed Non-Urgent</option>
                  <option value="EXPECTANT_BLACK">BLACK - Expectant / Deceased</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" style={{ fontWeight: '700' }}>Clinical Condition Assessment Summary</label>
                <textarea
                  rows={3}
                  value={conditionSummary}
                  onChange={(e) => setConditionSummary(e.target.value)}
                  placeholder="Describe patient observations, trauma severity, symptoms..."
                  required
                />
              </div>

              <div style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '1.25rem 0 0.75rem 0' }}>
                Vital Signs Telemetry
              </div>
              <div className="grid-2" style={{ gap: '0.875rem', marginBottom: '1.25rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Heart Rate (BPM)</label>
                  <input type="number" value={heartRate} onChange={(e) => setHeartRate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">SpO2 (%)</label>
                  <input type="number" value={spo2} onChange={(e) => setSpo2(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">BP Systolic</label>
                  <input type="number" value={bpSystolic} onChange={(e) => setBpSystolic(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">BP Diastolic</label>
                  <input type="number" value={bpDiastolic} onChange={(e) => setBpDiastolic(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0, gridColumn: 'span 2' }}>
                  <label className="form-label">Glasgow Coma Scale (GCS)</label>
                  <input type="number" value={gcs} onChange={(e) => setGcs(e.target.value)} />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Voice Dictation & Audio Clip</label>
                  <select value={voiceLang} onChange={(e) => setVoiceLang(e.target.value as SpeechLang)} style={{ padding: '0.22rem 0.45rem', fontSize: '0.72rem' }}>
                    <option value="en-IN">English (en-IN)</option>
                    <option value="te-IN">తెలుగు (te-IN)</option>
                    <option value="hi-IN">हिन्दी (hi-IN)</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input type="text" value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="Local recording URL (auto-populated)" style={{ flex: 1, fontSize: '0.8rem', fontFamily: 'var(--font-mono)' }} />
                  <button type="button" className={`btn ${isRecording ? 'btn-danger' : 'btn-secondary'}`} onClick={toggleRecording} style={{ whiteSpace: 'nowrap' }}>
                    {isRecording ? <MicOff size={15} /> : <Mic size={15} />}
                    {isRecording ? 'Stop' : 'Speak'}
                  </button>
                </div>
                {(isRecording || voiceMessage) && (
                  <div style={{ marginTop: '0.4rem', padding: '0.45rem 0.65rem', borderRadius: '4px', border: '1px solid var(--accent-blue)', backgroundColor: 'var(--accent-blue-bg)', fontSize: '0.72rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        {isRecording && <span className="pulse-dot" style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#EF4444', display: 'inline-block' }} />}
                        {voiceStatus === 'listening' ? `Listening... (${voiceLang})` : voiceStatus === 'fallback-recording' ? 'Local audio capture active' : voiceMessage}
                      </span>
                      {isRecording && <span style={{ fontFamily: 'var(--font-mono)' }}>MIC {micLevel}%</span>}
                    </div>
                    {interimText && <div style={{ marginTop: '0.25rem', fontFamily: 'var(--font-mono)', color: '#93C5FD' }}>Live: "{interimText}"</div>}
                  </div>
                )}
              </div>

              <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%', fontWeight: '700' }}>
                <Send size={18} /> Transmit Clinical Report
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
