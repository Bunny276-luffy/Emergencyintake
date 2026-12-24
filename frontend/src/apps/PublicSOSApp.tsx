import React, { useState, useRef, useEffect } from 'react';
import type { EmergencyIncident } from '../types';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { VoiceCaptureManager, type VoiceCaptureStatus } from '../utils/speechCapture';
import { LeafletMap, type MapMarkerItem, type MapRouteItem } from '../components/LeafletMap';
import {
  MapPin,
  CheckCircle,
  Search,
  AlertTriangle,
  Send,
  Loader2,
  Phone,
  Mic,
  MicOff,
  Camera,
  ChevronDown,
  Car,
  HeartPulse,
  Brain,
  Droplets,
  Wind,
  Flame,
} from 'lucide-react';

type VoiceLang = 'en' | 'te' | 'hi';

const EMERGENCY_TILES = [
  { id: 'ACCIDENT', label: 'Road Crash', icon: Car },
  { id: 'STEMI', label: 'Cardiac / Chest Pain', icon: HeartPulse },
  { id: 'STROKE', label: 'Unconscious / Stroke', icon: Brain },
  { id: 'MAJOR_TRAUMA', label: 'Severe Bleeding', icon: Droplets },
  { id: 'RESPIRATORY_DISTRESS', label: 'Breathing / Trauma', icon: Wind },
  { id: 'FIRE_BURN', label: 'Fire / Burn', icon: Flame },
];

const SYMPTOM_CHIPS: Record<VoiceLang, string[]> = {
  en: ['Unconscious', 'Active bleeding', 'Chest pain', 'Breathing difficulty', 'BP 84/54 SpO2 87%'],
  te: ['Spruha tapindi', 'Raktham', 'Chati noppi', 'Upiri aadatledu', 'Sadak hadsa'],
  hi: ['Behosh', 'Khoon beh raha', 'Seene mein dard', 'Saans nahi', 'Sadak hadsa'],
};

const LANG_LABEL: Record<VoiceLang, string> = {
  en: 'English',
  te: 'తెలుగు',
  hi: 'हिन्दी',
};

const SPEECH_LOCALE: Record<VoiceLang, string> = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
};

export const PublicSOSApp: React.FC = () => {
  const { user } = useAuth();
  const [emergencyType, setEmergencyType] = useState('ACCIDENT');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [myHistory, setMyHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Voice NLP (EN/TE/HI regex)
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en');
  const [voiceStatus, setVoiceStatus] = useState<VoiceCaptureStatus>('idle');
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);
  const [interimText, setInterimText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceResult, setVoiceResult] = useState<any>(null);
  const voiceMgrRef = useRef<VoiceCaptureManager | null>(null);
  const descriptionRef = useRef('');

  useEffect(() => {
    descriptionRef.current = description;
  }, [description]);

  useEffect(() => {
    return () => {
      voiceMgrRef.current?.stop();
    };
  }, []);

  const isListening = voiceStatus === 'listening' || voiceStatus === 'fallback-recording' || voiceStatus === 'requesting-mic';

  // Local OpenCV scene photo analysis
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionResult, setVisionResult] = useState<any>(null);

  // Optional accordion details
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [abhaId, setAbhaId] = useState('');
  const [bloodType, setBloodType] = useState('O+');
  const [medicalNotes, setMedicalNotes] = useState('');

  // Pre-fill verified citizen profile & load private SOS history
  useEffect(() => {
    if (!user || user.role !== 'CITIZEN') {
      setMyHistory([]);
      return;
    }
    if (user.phone) setReporterContact((prev) => prev || user.phone || '');
    if (user.fullName) setPatientName((prev) => prev || user.fullName || '');
    if (user.bloodGroup) setBloodType(user.bloodGroup);
    if (user.abhaId) setAbhaId((prev) => prev || user.abhaId || '');

    let cancelled = false;
    setHistoryLoading(true);
    api.getMyCitizenSOS()
      .then((rows) => {
        if (!cancelled) setMyHistory(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // GPS, South India place autocomplete & submission state
  const [placeSuggestions, setPlaceSuggestions] = useState<Array<{ name: string; label: string; state: string; latitude: number; longitude: number; source: string }>>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchTimerRef = useRef<any>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitted, setSubmitted] = useState<{ incident: EmergencyIncident; dedup?: any; dispatchSummary?: any } | null>(null);

  // Lookup
  const [lookupId, setLookupId] = useState('');
  const [lookupResult, setLookupResult] = useState<any | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser GPS unavailable. Type landmark below.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        if (!address.trim()) setAddress('GPS Locked Location');
        setGpsLoading(false);
      },
      () => {
        setGpsError('GPS access denied. Type any South India area, town, pincode, or hospital above.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  const handleAddressInput = (value: string) => {
    setAddress(value);
    setCoords(null);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (value.trim().length < 2) {
      setPlaceSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    searchTimerRef.current = setTimeout(async () => {
      setPlacesLoading(true);
      try {
        const list = await api.searchPlaces(value.trim());
        setPlaceSuggestions(Array.isArray(list) ? list : []);
        setShowSuggestions(true);
      } catch {
        setPlaceSuggestions([]);
      } finally {
        setPlacesLoading(false);
      }
    }, 300);
  };

  const handlePickPlace = (place: { name: string; label: string; state: string; latitude: number; longitude: number; source: string }) => {
    setCoords({ latitude: place.latitude, longitude: place.longitude });
    setAddress(place.label.length > 90 ? `${place.name}, ${place.state}` : place.label);
    setShowSuggestions(false);
    setPlaceSuggestions([]);
    setGpsError(null);
  };

  const runVoiceParser = async (text: string, lang: VoiceLang) => {
    if (!text.trim()) return;
    setVoiceLoading(true);
    try {
      const parsed = await api.triageVoice({ transcript: text, lang });
      setVoiceResult(parsed);
    } catch {
      // Keep UI responsive; caller can still dispatch immediately
    } finally {
      setVoiceLoading(false);
    }
  };

  const handleToggleVoice = async () => {
    if (!voiceMgrRef.current) {
      voiceMgrRef.current = new VoiceCaptureManager();
    }
    if (isListening) {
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
    setRecordedAudioUrl(null);

    await voiceMgrRef.current.start(SPEECH_LOCALE[voiceLang] as 'en-IN' | 'te-IN' | 'hi-IN', {
      onStatus: (status, msg) => {
        setVoiceStatus(status);
        setVoiceMessage(msg || null);
      },
      onLevel: (lvl) => setMicLevel(lvl),
      onInterim: (text) => setInterimText(text),
      onFinal: (chunk) => {
        const current = descriptionRef.current.trim();
        const next = current ? `${current} ${chunk}` : chunk;
        descriptionRef.current = next;
        setDescription(next);
        runVoiceParser(next, voiceLang);
      },
      onAudioReady: (url) => setRecordedAudioUrl(url),
      onError: (_code, msg) => {
        setVoiceMessage(msg);
      },
    });
  };

  const handleAddChip = (chip: string) => {
    const next = description.trim() ? `${description.trim()}, ${chip}` : chip;
    setDescription(next);
    runVoiceParser(next, voiceLang);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      setPhotoPreview(dataUrl);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setVisionLoading(true);
      try {
        const findings = await api.predictVision({ imageBase64: base64 });
        setVisionResult(findings);
      } catch (err: any) {
        setVisionResult({ error: err.message || 'Local OpenCV check unavailable' });
      } finally {
        setVisionLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!reporterContact.trim()) {
      setError('Enter a callback mobile number.');
      return;
    }

    if (!coords) {
      setError('Select a South India area/pincode from search suggestions or tap Detect GPS Location.');
      return;
    }
    const activeCoords = coords;
    const key = idempotencyKey || crypto.randomUUID();
    if (!idempotencyKey) setIdempotencyKey(key);

    setLoading(true);
    setError(null);

    const descParts = [description.trim() || `${emergencyType.replace('_', ' ')} reported`];
    if (visionResult && !visionResult.error && visionResult.scene_urgency_boost > 0) {
      const flags = [
        visionResult.blood_detected ? 'blood' : null,
        visionResult.fire_detected ? 'fire' : null,
        visionResult.debris_detected ? 'debris' : null,
      ].filter(Boolean);
      if (flags.length) descParts.push(`[OpenCV: ${flags.join('/')}]`);
    }

    try {
      const res = await api.sosDedup({
        emergencyType,
        location: {
          latitude: activeCoords.latitude,
          longitude: activeCoords.longitude,
          address: address.trim() || 'GPS Reported Location',
        },
        description: descParts.join(' '),
        reporterContact: reporterContact.trim(),
        idempotencyKey: key,
        patientInfo:
          patientName || abhaId || medicalNotes
            ? {
                name: patientName || undefined,
                age: patientAge ? parseInt(patientAge, 10) : undefined,
                bloodType,
                knownMedicalConditions: [
                  ...(abhaId ? [`ABHA:${abhaId}`] : []),
                  ...(medicalNotes ? medicalNotes.split(',').map((s) => s.trim()).filter(Boolean) : []),
                ],
              }
            : undefined,
      });
      setSubmitted({ incident: res.incident, dedup: res.dedup, dispatchSummary: res.dispatchSummary });
      setIdempotencyKey('');
      if (user?.role === 'CITIZEN') {
        api.getMyCitizenSOS().then((rows) => setMyHistory(Array.isArray(rows) ? rows : [])).catch(() => {});
      }
    } catch (err: any) {
      setError(err.message || 'Unable to transmit SOS. Call 108 directly.');
    } finally {
      setLoading(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupId.trim()) return;
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await api.getPublicIncident(lookupId.trim());
      setLookupResult(res);
    } catch (err: any) {
      setLookupError(err.message);
    }
  };

  const renderDispatchSummary = (inc: EmergencyIncident, summary: any) => {
    if (!summary) return null;
    const amb = summary.assignedAmbulance;
    const hosp = summary.destinationHospital;
    const hold = summary.bedHold;
    const alert = summary.outboundAlert;
    const route = summary.route;

    const markers: MapMarkerItem[] = [];
    const routes: MapRouteItem[] = [];

    if (inc?.location) {
      markers.push({
        id: `sos-${inc.id}`,
        lat: inc.location.latitude,
        lng: inc.location.longitude,
        label: `SOS Scene`,
        type: 'INCIDENT',
        details: inc.location.address || inc.emergencyType,
      });
    }
    if (amb?.currentLocation) {
      markers.push({
        id: `amb-${amb.id}`,
        lat: amb.currentLocation.latitude,
        lng: amb.currentLocation.longitude,
        label: `${amb.vehicleNumber} (${amb.callsign})`,
        type: 'AMBULANCE',
        details: `ETA ~${amb.etaMinutes ?? '?'} min · ${amb.distanceKm ?? '?'} km`,
      });
    }
    if (hosp?.location) {
      markers.push({
        id: `hosp-${hosp.id}`,
        lat: hosp.location.latitude,
        lng: hosp.location.longitude,
        label: hosp.name,
        type: 'HOSPITAL',
        details: `${hosp.address} · ${hosp.distanceKm ?? '?'} km`,
      });
    }
    if (route?.ambulanceToScene?.length >= 2) {
      const pts = route.ambulanceToScene.map((p: any) => [p.latitude, p.longitude] as [number, number]);
      routes.push({ from: pts[0], to: pts[pts.length - 1], path: pts, color: '#EF4444', dashed: false });
    }
    if (route?.sceneToHospital?.length >= 2) {
      const pts = route.sceneToHospital.map((p: any) => [p.latitude, p.longitude] as [number, number]);
      routes.push({ from: pts[0], to: pts[pts.length - 1], path: pts, color: '#10B981', dashed: true });
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.85rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
          {/* Assigned Ambulance */}
          <div style={{ padding: '0.9rem', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <span className="sos-section-label" style={{ marginBottom: 0 }}>ASSIGNED AMBULANCE</span>
              {amb && <span className="badge badge-blue">{amb.fleetTier}</span>}
            </div>
            {amb ? (
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', lineHeight: 1.65 }}>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>{amb.vehicleNumber}</div>
                <div style={{ color: '#93C5FD' }}>Callsign: {amb.callsign}</div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {amb.distanceKm !== undefined ? `${amb.distanceKm} km` : 'Calculating'} · ETA{' '}
                  <strong style={{ color: '#FCD34D' }}>~{amb.etaMinutes ?? '—'} min</strong>
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Driver: {amb.driverName}</div>
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Allocating nearest unit...</div>
            )}
          </div>

          {/* Nearest Capable Hospital + 20m Bed-Hold */}
          <div style={{ padding: '0.9rem', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <span className="sos-section-label" style={{ marginBottom: 0 }}>RECEIVING HOSPITAL</span>
              {hold && <span className="badge badge-amber">20M HOLD: {hold.status}</span>}
            </div>
            {hosp ? (
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', lineHeight: 1.65 }}>
                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>{hosp.name}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{hosp.address}</div>
                <div style={{ color: '#6EE7B7' }}>
                  {hosp.distanceKm !== undefined ? `${hosp.distanceKm} km from scene` : ''} · L{hosp.traumaCenterLevel} Trauma
                </div>
                {hold && (
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                    Lock: {hold.id} ({hold.bedType})
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Selecting trauma hospital...</div>
            )}
          </div>
        </div>

        {/* Outbound Ambulance Alert */}
        {alert && (
          <div style={{ padding: '0.65rem 0.85rem', backgroundColor: 'var(--accent-blue-bg)', border: '1px solid rgba(59,130,246,0.35)', borderRadius: '4px', fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: '#BFDBFE' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.2rem' }}>
              <strong>OUTBOUND AMBULANCE ALERT SENT ({alert.channel})</strong>
              <span style={{ color: '#93C5FD' }}>{new Date(alert.sentAt).toLocaleTimeString()}</span>
            </div>
            <div>{alert.message}</div>
          </div>
        )}

        {/* OSRM / Haversine Fallback Route Polyline Map */}
        {markers.length > 0 && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <span className="sos-section-label" style={{ marginBottom: 0 }}>DISPATCH & HOSPITAL ROUTE POLYLINE</span>
              {route && (
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <span className="badge badge-gray" style={{ fontSize: '0.62rem' }}>{route.polylineSource}</span>
                  <span className="badge badge-green" style={{ fontSize: '0.62rem' }}>
                    {route.totalDistanceKm} km · ~{route.totalDurationMinutes} min total
                  </span>
                </div>
              )}
            </div>
            <LeafletMap markers={markers} routes={routes} height="280px" center={[inc.location.latitude, inc.location.longitude]} />
          </div>
        )}
      </div>
    );
  };

  if (submitted) {
    const isDup = submitted.dedup?.action === 'DUPLICATE';
    return (
      <div style={{ maxWidth: '940px', margin: '1.25rem auto', padding: '0 1rem 2rem' }}>
        <div className="card" style={{ padding: '1.5rem', borderColor: 'var(--accent-green)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
              <CheckCircle size={26} color="var(--accent-green)" />
              <div>
                <h1 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#6EE7B7', margin: 0 }}>
                  {isDup ? 'LINKED TO ACTIVE 108 INCIDENT' : '108 AMBULANCE DISPATCHED & BED LOCKED'}
                </h1>
                <div style={{ fontSize: '0.74rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                  {isDup
                    ? `Haversine 200m Dedup: ${submitted.dedup.distanceMeters}m match · Witness count ${submitted.dedup.witnessCount}`
                    : `Incident ${submitted.incident.id} · ${submitted.incident.status} · ${submitted.incident.emergencyType}`}
                </div>
              </div>
            </div>
            <button className="btn btn-secondary" onClick={() => setSubmitted(null)} style={{ padding: '0.4rem 0.85rem', fontSize: '0.78rem' }}>
              New SOS Report
            </button>
          </div>

          {renderDispatchSummary(submitted.incident, submitted.dispatchSummary)}
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1160px', margin: '0 auto', padding: '1.25rem 1.25rem 2rem' }}>
      {error && (
        <div
          style={{
            backgroundColor: 'var(--accent-red-bg)',
            border: '1px solid var(--accent-red)',
            borderRadius: '4px',
            padding: '0.6rem 0.875rem',
            marginBottom: '0.875rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.82rem',
            color: '#FCA5A5',
          }}
        >
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
            gap: '1rem',
            alignItems: 'start',
          }}
        >
          {/* LEFT: Incident Type + GPS/Landmark + Callback + Dispatch CTA */}
          <div className="card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <div className="sos-section-label">EMERGENCY TYPE</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem' }}>
                {EMERGENCY_TILES.map((tile) => {
                  const Icon = tile.icon;
                  const active = emergencyType === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => setEmergencyType(tile.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.55rem',
                        padding: '0.7rem 0.75rem',
                        borderRadius: '4px',
                        border: `1px solid ${active ? 'var(--accent-red)' : 'var(--border-color)'}`,
                        backgroundColor: active ? 'var(--accent-red-bg)' : 'var(--bg-primary)',
                        color: active ? '#FCA5A5' : 'var(--text-primary)',
                        fontWeight: active ? 700 : 500,
                        fontSize: '0.85rem',
                        textAlign: 'left',
                      }}
                    >
                      <Icon size={17} color={active ? 'var(--accent-red)' : 'var(--text-muted)'} />
                      <span>{tile.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span className="sos-section-label" style={{ marginBottom: 0 }}>SOUTH INDIA LOCATION / AREA / PINCODE</span>
                {coords ? (
                  <span className="badge badge-green" style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)' }}>
                    PINNED {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
                  </span>
                ) : (
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {placesLoading ? 'Searching...' : 'TS · AP · KA · TN · KL · PY'}
                  </span>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => handleAddressInput(e.target.value)}
                    onFocus={() => placeSuggestions.length > 0 && setShowSuggestions(true)}
                    placeholder="Type area, town, pincode, or hospital (e.g. Kukatpally, 500072)"
                    style={{ flex: 1, padding: '0.625rem 0.75rem' }}
                    autoComplete="off"
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDetectGPS}
                    disabled={gpsLoading}
                    style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap', fontSize: '0.82rem' }}
                  >
                    {gpsLoading ? <Loader2 size={15} className="spin" /> : <MapPin size={15} color="var(--accent-blue)" />}
                    Detect GPS Location
                  </button>
                </div>
                {showSuggestions && placeSuggestions.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 50,
                      marginTop: '0.25rem',
                      backgroundColor: '#12161F',
                      border: '1px solid #2E3A4D',
                      borderRadius: '4px',
                      maxHeight: '240px',
                      overflowY: 'auto',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                    }}
                  >
                    {placeSuggestions.map((pl, idx) => (
                      <button
                        key={`${pl.latitude}-${pl.longitude}-${idx}`}
                        type="button"
                        onClick={() => handlePickPlace(pl)}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '0.55rem 0.75rem',
                          borderBottom: '1px solid #1E2633',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem',
                          fontSize: '0.8rem',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {pl.name}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {pl.label}
                          </div>
                        </div>
                        <span className="badge badge-gray" style={{ fontSize: '0.58rem', flexShrink: 0 }}>
                          {pl.source === 'NOMINATIM' ? 'OSM' : pl.source === 'POSTGIS_HOSPITAL' ? 'HOSP' : 'AREA'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {gpsError && (
                <div style={{ fontSize: '0.75rem', color: '#FCD34D', marginTop: '0.35rem' }}>{gpsError}</div>
              )}
            </div>

            <div>
              <div className="sos-section-label">CALLBACK MOBILE (+91)</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Phone size={15} color="var(--text-muted)" />
                <input
                  type="tel"
                  value={reporterContact}
                  onChange={(e) => setReporterContact(e.target.value)}
                  placeholder="+91 98765 43210"
                  style={{ flex: 1, padding: '0.625rem 0.75rem', fontFamily: 'var(--font-mono)' }}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-danger btn-lg"
              disabled={loading}
              style={{
                width: '100%',
                fontWeight: 800,
                letterSpacing: '0.03em',
                fontSize: '0.98rem',
                padding: '0.95rem 1.25rem',
              }}
            >
              {loading ? <Loader2 size={18} className="spin" /> : <Send size={18} />}
              {loading ? 'DISPATCHING 108...' : 'DISPATCH 108 AMBULANCE NOW'}
            </button>
          </div>

          {/* RIGHT: Voice (EN/TE/HI) + Local OpenCV Photo + Accordion */}
          <div className="card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Voice NLP Block */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                <span className="sos-section-label" style={{ marginBottom: 0 }}>VOICE TRIAGE (REGEX NLP)</span>
                <div style={{ display: 'flex', gap: '0.25rem' }}>
                  {(['en', 'te', 'hi'] as VoiceLang[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setVoiceLang(l)}
                      className={`btn ${voiceLang === l ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ padding: '0.18rem 0.5rem', fontSize: '0.72rem' }}
                    >
                      {LANG_LABEL[l]}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => description.trim() && runVoiceParser(description, voiceLang)}
                  placeholder="Speak or type condition (e.g. chest pain, BP 84/54, SpO2 87%)"
                  style={{ flex: 1, padding: '0.55rem 0.7rem', fontSize: '0.85rem', resize: 'vertical' }}
                />
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`btn ${isListening ? 'btn-danger' : 'btn-secondary'}`}
                  style={{ padding: '0.45rem 0.85rem', whiteSpace: 'nowrap', flexDirection: 'column', gap: '0.2rem', fontSize: '0.7rem', minWidth: '88px' }}
                  title={isListening ? 'Click to stop listening' : 'Request microphone & start voice dictation'}
                >
                  {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                  {isListening ? 'Stop' : 'Speak'}
                </button>
              </div>

              {(isListening || voiceMessage) && (
                <div
                  style={{
                    marginBottom: '0.5rem',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '4px',
                    border: `1px solid ${voiceStatus === 'error' ? 'var(--accent-red)' : voiceStatus === 'fallback-recording' ? 'var(--accent-amber)' : 'var(--accent-blue)'}`,
                    backgroundColor: voiceStatus === 'error' ? 'var(--accent-red-bg)' : voiceStatus === 'fallback-recording' ? 'var(--accent-amber-bg)' : 'var(--accent-blue-bg)',
                    fontSize: '0.73rem',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                      {isListening && (
                        <span
                          className="pulse-dot"
                          style={{
                            width: '7px',
                            height: '7px',
                            borderRadius: '50%',
                            backgroundColor: voiceStatus === 'fallback-recording' ? 'var(--accent-amber)' : '#EF4444',
                            display: 'inline-block',
                          }}
                        />
                      )}
                      {voiceStatus === 'listening'
                        ? `Listening... (Click Stop) · ${SPEECH_LOCALE[voiceLang]}`
                        : voiceStatus === 'fallback-recording'
                          ? 'Recording Audio Locally (Click Stop)'
                          : voiceStatus === 'requesting-mic'
                            ? 'Requesting microphone permission...'
                            : voiceMessage}
                    </span>
                    {isListening && (
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                        MIC {micLevel}%
                      </span>
                    )}
                  </div>
                  {isListening && (
                    <div style={{ width: '100%', height: '4px', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: '2px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(4, micLevel)}%`,
                          height: '100%',
                          backgroundColor: voiceStatus === 'fallback-recording' ? 'var(--accent-amber)' : '#EF4444',
                          transition: 'width 80ms linear',
                        }}
                      />
                    </div>
                  )}
                  {interimText && (
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: '#93C5FD' }}>
                      Live: "{interimText}"
                    </div>
                  )}
                  {voiceStatus === 'fallback-recording' && voiceMessage && (
                    <div style={{ fontSize: '0.7rem', color: '#FCD34D' }}>{voiceMessage}</div>
                  )}
                </div>
              )}

              {recordedAudioUrl && !isListening && (
                <div style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>CAPTURED CLIP:</span>
                  <audio controls src={recordedAudioUrl} style={{ height: '26px', flex: 1 }} />
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {SYMPTOM_CHIPS[voiceLang].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleAddChip(chip)}
                    style={{
                      fontSize: '0.72rem',
                      padding: '0.22rem 0.5rem',
                      borderRadius: '4px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-primary)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    + {chip}
                  </button>
                ))}
              </div>

              {voiceLoading && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                  Parsing with deterministic regex NLP...
                </div>
              )}

              {voiceResult && (
                <div
                  style={{
                    marginTop: '0.5rem',
                    padding: '0.5rem 0.65rem',
                    backgroundColor: 'var(--bg-primary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '4px',
                    fontSize: '0.74rem',
                    fontFamily: 'var(--font-mono)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.45rem',
                    alignItems: 'center',
                  }}
                >
                  <span className={`badge badge-${voiceResult.als_recommended ? 'red' : 'blue'}`} style={{ fontSize: '0.62rem', whiteSpace: 'nowrap' }}>
                    {voiceResult.als_recommended ? 'ALS REQUIRED' : 'BLS OK'}
                  </span>
                  <span>Urgency {voiceResult.scene_urgency}/4</span>
                  {voiceResult.detected_symptoms?.length > 0 && (
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {voiceResult.detected_symptoms.join(', ')}
                    </span>
                  )}
                  {voiceResult.blood_pressure && <span>BP {voiceResult.blood_pressure}</span>}
                  {voiceResult.spo2 && <span>SpO2 {voiceResult.spo2}%</span>}
                </div>
              )}
            </div>

            {/* OpenCV Scene Photo */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                <span className="sos-section-label" style={{ marginBottom: 0 }}>SCENE PHOTO (LOCAL OPENCV HAZARD CHECK)</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                  style={{ padding: '0.28rem 0.65rem', fontSize: '0.75rem' }}
                >
                  <Camera size={14} /> Upload Photo
                </button>
              </div>

              {photoPreview ? (
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  <img
                    src={photoPreview}
                    alt="Uploaded scene"
                    style={{ width: '76px', height: '56px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--border-color)' }}
                  />
                  <div style={{ fontSize: '0.74rem', fontFamily: 'var(--font-mono)', flex: 1 }}>
                    {visionLoading ? (
                      <span style={{ color: 'var(--text-muted)' }}>Running OpenCV pixel/hazard check...</span>
                    ) : visionResult?.error ? (
                      <span style={{ color: '#FCD34D' }}>{visionResult.error}</span>
                    ) : visionResult ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                        <span className={`badge badge-${visionResult.blood_detected ? 'red' : 'gray'}`} style={{ fontSize: '0.62rem' }}>
                          Blood: {visionResult.blood_detected ? 'YES' : 'NO'}
                        </span>
                        <span className={`badge badge-${visionResult.fire_detected ? 'amber' : 'gray'}`} style={{ fontSize: '0.62rem' }}>
                          Fire: {visionResult.fire_detected ? 'YES' : 'NO'}
                        </span>
                        <span className={`badge badge-${visionResult.debris_detected ? 'amber' : 'gray'}`} style={{ fontSize: '0.62rem' }}>
                          Debris: {visionResult.debris_detected ? 'YES' : 'NO'}
                        </span>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          Boost +{visionResult.scene_urgency_boost}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: '1px dashed var(--border-color-hover)',
                    borderRadius: '4px',
                    padding: '0.65rem 0.75rem',
                    fontSize: '0.78rem',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    backgroundColor: 'var(--bg-primary)',
                  }}
                >
                  Optional: attach crash photo for local OpenCV blood, fire, smoke & debris check (no cloud upload).
                </div>
              )}
            </div>

            {/* Collapsed Optional Patient / ABHA Accordion */}
            <details style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
              <summary
                style={{
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  listStyle: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <ChevronDown size={14} /> + Optional Patient / ABHA Details
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 90px', gap: '0.5rem', marginTop: '0.65rem' }}>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Patient name"
                  style={{ padding: '0.5rem 0.65rem', fontSize: '0.82rem' }}
                />
                <input
                  type="number"
                  value={patientAge}
                  onChange={(e) => setPatientAge(e.target.value)}
                  placeholder="Age"
                  style={{ padding: '0.5rem 0.65rem', fontSize: '0.82rem' }}
                />
                <select
                  value={bloodType}
                  onChange={(e) => setBloodType(e.target.value)}
                  style={{ padding: '0.5rem', fontSize: '0.82rem' }}
                >
                  {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={abhaId}
                  onChange={(e) => setAbhaId(e.target.value)}
                  placeholder="ABHA ID (optional)"
                  style={{ gridColumn: 'span 1', padding: '0.5rem 0.65rem', fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}
                />
                <input
                  type="text"
                  value={medicalNotes}
                  onChange={(e) => setMedicalNotes(e.target.value)}
                  placeholder="Allergies / conditions"
                  style={{ gridColumn: 'span 2', padding: '0.5rem 0.65rem', fontSize: '0.82rem' }}
                />
              </div>
            </details>
          </div>
        </div>
      </form>

      {/* Compact Tracking Bar + Deterministic Engine Footer */}
      <div
        className="card"
        style={{
          marginTop: '0.875rem',
          padding: '0.75rem 1rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <form onSubmit={handleLookup} style={{ display: 'flex', gap: '0.5rem', flex: '1 1 320px', maxWidth: '480px' }}>
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Track Incident ID (e.g. INC-...)"
            style={{ flex: 1, padding: '0.42rem 0.7rem', fontSize: '0.8rem', fontFamily: 'var(--font-mono)' }}
          />
          <button type="submit" className="btn btn-secondary" style={{ padding: '0.42rem 0.8rem', fontSize: '0.78rem' }}>
            <Search size={13} /> Track
          </button>
        </form>

        <div style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          100% Internal Deterministic Engines · Regex EN/TE/HI NLP · OpenCV Pixel Check · Haversine 200m Dedup
        </div>
      </div>

      {lookupError && (
        <div style={{ marginTop: '0.5rem', fontSize: '0.8rem', color: '#FCA5A5' }}>{lookupError}</div>
      )}
      {lookupResult && (
        <div className="card" style={{ marginTop: '0.65rem', padding: '1rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', alignItems: 'center' }}>
            <span><strong>ID:</strong> {lookupResult.id}</span>
            <span><strong>Status:</strong> <span className="badge badge-blue">{lookupResult.status}</span></span>
            <span><strong>Unit:</strong> {lookupResult.dispatchSummary?.assignedAmbulance?.vehicleNumber || lookupResult.assignedAmbulanceId || 'Assigning'}</span>
            <span><strong>Hospital:</strong> {lookupResult.dispatchSummary?.destinationHospital?.name || lookupResult.destinationHospitalId || 'Matching'}</span>
          </div>
          {renderDispatchSummary(lookupResult, lookupResult.dispatchSummary)}
        </div>
      )}

      {/* Authenticated Citizen Private SOS History */}
      {user?.role === 'CITIZEN' && (
        <div className="card" style={{ marginTop: '0.875rem', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
            <span className="sos-section-label" style={{ marginBottom: 0 }}>
              MY PRIVATE SOS HISTORY ({myHistory.length})
            </span>
            <span className="badge badge-blue" style={{ fontSize: '0.62rem' }}>OWNER-ISOLATED</span>
          </div>
          {historyLoading ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Loading your incidents...</div>
          ) : myHistory.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              No SOS incidents linked to your account yet. Emergency requests submitted while signed in appear here privately.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {myHistory.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.55rem 0.7rem',
                    backgroundColor: 'var(--bg-primary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '4px',
                    fontSize: '0.76rem',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
                    <strong>{item.id}</strong>
                    <span className="badge badge-blue" style={{ fontSize: '0.6rem' }}>{item.status}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>{item.emergencyType}</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {item.dispatchSummary?.assignedAmbulance?.vehicleNumber || 'Assigning'} &rarr;{' '}
                      {item.dispatchSummary?.destinationHospital?.name || 'Matching'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.2rem 0.55rem', fontSize: '0.7rem' }}
                    onClick={() => {
                      setLookupId(item.id);
                      setLookupResult(item);
                    }}
                  >
                    View Map
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
