import type {
  EmergencyIncident,
  Ambulance,
  Hospital,
  ParamedicReport,
  BedReservation,
  SystemHealthReport,
  SystemErrorRecord,
  AuditLogEntry,
  AmbulanceStatus,
} from '../types';

const rawApiBase = ((import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
export const API_BASE_URL = rawApiBase;

async function fetchJSON<T>(endpoint: string, options?: RequestInit): Promise<T> {
  let response: Response;
  const token = localStorage.getItem('auth_token');
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options?.headers,
      },
      ...options,
    });
  } catch (err: any) {
    throw new Error(`EVAKUATOR Core backend service is unreachable at ${API_BASE_URL}. Ensure backend dev server is running on port 4000.`);
  }

  const data = await response.json();
  if (!response.ok || !data.success) {
    const errorMsg = data.error?.message || data.message || `API request failed with status ${response.status}`;
    
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('api:unauthorized'));
    } else if (response.status === 403) {
      window.dispatchEvent(new CustomEvent('api:forbidden', { detail: errorMsg }));
    } else if (response.status === 429) {
      window.dispatchEvent(new CustomEvent('api:ratelimit', { detail: errorMsg }));
    }
    
    throw new Error(errorMsg);
  }

  return data.data !== undefined ? data.data : data;
}

export const api = {
  // Health
  checkHealth: async (): Promise<boolean> => {
    try {
      const res = await fetch(`${API_BASE_URL}/health`, { method: 'GET' });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Auth
  login: (credentials: { username: string; password: string }) =>
    fetchJSON<{ token: string; refreshToken?: string; user: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),

  register: (data: {
    username?: string;
    password: string;
    role: string;
    fullName?: string;
    email?: string;
    phone?: string;
    bloodGroup?: string;
    emergencyContact?: string;
    abhaId?: string;
    hospitalId?: string;
    ambulanceId?: string;
  }) =>
    fetchJSON<{ success: boolean; message: string; token?: string; refreshToken?: string; user: any }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  me: () => fetchJSON<{ success: boolean; user: any }>('/auth/me'),

  refresh: (refreshToken: string) =>
    fetchJSON<{ success: boolean; token: string; refreshToken: string; user: any }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  logout: () => fetchJSON<{ success: boolean }>('/auth/logout', { method: 'POST' }),

  searchAuthUnits: (q: string, type: 'hospital' | 'ambulance') =>
    fetchJSON<any[]>(`/auth/units?q=${encodeURIComponent(q)}&type=${type}`),

  getMyCitizenSOS: () => fetchJSON<any[]>('/citizen/sos'),

  getMyCitizenSOSById: (id: string) => fetchJSON<any>(`/citizen/sos/${id}`),

  // Public SOS
  createPublicSOS: (payload: {
    emergencyType: string;
    location: { latitude: number; longitude: number; address?: string };
    description: string;
    reporterContact?: string;
    patientInfo?: {
      name?: string;
      age?: number;
      gender?: 'MALE' | 'FEMALE' | 'OTHER';
      knownMedicalConditions?: string[];
      allergies?: string[];
      bloodType?: string;
    };
  }) => fetchJSON<{ incident: EmergencyIncident; patient?: any }>('/public/sos', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  getPublicIncident: (incidentId: string) =>
    fetchJSON<EmergencyIncident>(`/public/incident/${incidentId}`),

  // Ambulance Driver
  getAmbulanceStatus: (ambulanceId: string) =>
    fetchJSON<Ambulance>(`/ambulance/${ambulanceId}/status`),

  getAmbulanceAssignment: (ambulanceId: string) =>
    fetchJSON<{ ambulance: Ambulance; incident?: EmergencyIncident }>(`/ambulance/${ambulanceId}/assignment`),

  updateAmbulanceLocation: (
    ambulanceId: string,
    latitudeOrCoords: number | { latitude: number; longitude: number },
    longitude?: number
  ) => {
    const coords = typeof latitudeOrCoords === 'object'
      ? latitudeOrCoords
      : { latitude: latitudeOrCoords, longitude: longitude! };
    return fetchJSON<Ambulance>(`/ambulance/${ambulanceId}/location`, {
      method: 'PATCH',
      body: JSON.stringify(coords),
    });
  },

  updateAmbulanceStatus: (ambulanceId: string, status: AmbulanceStatus) =>
    fetchJSON<Ambulance>(`/ambulance/${ambulanceId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  acknowledgeAmbulanceAssignment: (ambulanceId: string) =>
    fetchJSON<Ambulance>(`/ambulance/${ambulanceId}/acknowledge`, { method: 'POST' }),

  reportPatientArrival: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/arrive-patient`, { method: 'POST' }),
  arriveAtPatient: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/arrive-patient`, { method: 'POST' }),

  reportPatientDeparture: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/depart-patient`, { method: 'POST' }),
  departWithPatient: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/depart-patient`, { method: 'POST' }),

  reportHospitalArrival: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/arrive-hospital`, { method: 'POST' }),
  arriveAtHospital: (ambulanceId: string) =>
    fetchJSON<EmergencyIncident>(`/ambulance/${ambulanceId}/arrive-hospital`, { method: 'POST' }),

  completeHandoff: (ambulanceId: string) =>
    fetchJSON<{ ambulance: Ambulance; incident: EmergencyIncident }>(`/ambulance/${ambulanceId}/handoff-complete`, { method: 'POST' }),
  completeHospitalHandoff: (ambulanceId: string) =>
    fetchJSON<{ ambulance: Ambulance; incident: EmergencyIncident }>(`/ambulance/${ambulanceId}/handoff-complete`, { method: 'POST' }),

  // Paramedic Team
  getAssignedParamedicIncident: (incidentId: string) =>
    fetchJSON<{ incident: EmergencyIncident; patient?: any; report?: ParamedicReport }>(`/paramedic/incident/${incidentId}`),

  submitClinicalReport: (payload: {
    incidentId: string;
    patientConditionSummary: string;
    triageLevel: string;
    vitals: any;
    voiceReportAudioUrl?: string;
  }) => fetchJSON<ParamedicReport>('/paramedic/report', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  getClinicalReport: (incidentId: string) =>
    fetchJSON<ParamedicReport>(`/paramedic/report/${incidentId}`),

  structureVoiceReportAI: (audioUrl?: string, rawNotes?: string) =>
    fetchJSON<any>('/paramedic/ai/structure-report', {
      method: 'POST',
      body: JSON.stringify({ audioUrl, rawNotes }),
    }),

  // Hospital ER
  getHospitalProfile: (hospitalId: string) =>
    fetchJSON<Hospital>(`/hospital/${hospitalId}/profile`),

  updateHospitalCapacity: (hospitalId: string, capacityInfo: any) =>
    fetchJSON<Hospital>(`/hospital/${hospitalId}/capacity`, {
      method: 'PATCH',
      body: JSON.stringify(capacityInfo),
    }),

  getHospitalReservations: (hospitalId: string) =>
    fetchJSON<BedReservation[]>(`/hospital/${hospitalId}/reservations`),

  acceptHospitalReservation: (hospitalId: string, reservationId: string) =>
    fetchJSON<BedReservation>(`/hospital/${hospitalId}/reservation/${reservationId}/accept`, { method: 'POST' }),

  rejectHospitalReservation: (hospitalId: string, reservationId: string, reason: string) =>
    fetchJSON<BedReservation>(`/hospital/${hospitalId}/reservation/${reservationId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  generateHospitalPreArrivalSummary: (hospitalId: string, incidentId: string) =>
    fetchJSON<any>(`/hospital/${hospitalId}/incident/${incidentId}/ai-summary`),

  // 108 Dispatch Center
  listActiveIncidents: () => fetchJSON<EmergencyIncident[]>('/dispatch/incidents'),

  getIncidentDetails: (incidentId: string) => fetchJSON<any>(`/dispatch/incident/${incidentId}`),

  listAvailableAmbulances: () => fetchJSON<Ambulance[]>('/dispatch/ambulances/available'),

  findNearestAmbulances: (latitude: number, longitude: number, radiusMeters = 50000) =>
    fetchJSON<Array<{ ambulanceId: string; distanceMeters: number }>>(
      `/dispatch/ambulances/nearest?latitude=${latitude}&longitude=${longitude}&radiusMeters=${radiusMeters}`
    ),

  assignAmbulance: (
    incidentIdOrPayload: string | { incidentId: string; ambulanceId: string; hospitalId?: string; notes?: string },
    ambulanceId?: string,
    hospitalId?: string,
    notes?: string
  ) => {
    const payload = typeof incidentIdOrPayload === 'string'
      ? { incidentId: incidentIdOrPayload, ambulanceId: ambulanceId!, hospitalId, notes }
      : incidentIdOrPayload;
    return fetchJSON<{ success: boolean; message: string }>('/dispatch/assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  findCandidateHospitals: async (latitude: number, longitude: number, requiredBedType = 'EMERGENCY', radiusMeters = 50000) => {
    const raw = await fetchJSON<any[]>(
      `/dispatch/hospitals/candidate?latitude=${latitude}&longitude=${longitude}&requiredBedType=${requiredBedType}&radiusMeters=${radiusMeters}`
    );
    if (!Array.isArray(raw)) return [];
    return raw.map((item: any) => {
      const h = item?.hospital ? item.hospital : item;
      return {
        ...h,
        distanceMeters: item?.distanceMeters ?? h?.distanceMeters,
      };
    });
  },

  createHospitalReservation: (incidentId: string, hospitalId: string, bedType = 'EMERGENCY') =>
    fetchJSON<BedReservation>('/dispatch/reservation', {
      method: 'POST',
      body: JSON.stringify({ incidentId, hospitalId, bedType }),
    }),

  executeReroute: (
    incidentIdOrPayload: string | { incidentId: string; ambulanceId: string; newHospitalId: string; reason: string },
    ambulanceId?: string,
    newHospitalId?: string,
    reason?: string
  ) => {
    const payload = typeof incidentIdOrPayload === 'string'
      ? { incidentId: incidentIdOrPayload, ambulanceId: ambulanceId!, newHospitalId: newHospitalId!, reason: reason! }
      : incidentIdOrPayload;
    return fetchJSON<{ success: boolean; message: string }>('/dispatch/reroute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  executeEmergencyReroute: (
    incidentIdOrPayload: string | { incidentId: string; ambulanceId: string; newHospitalId: string; reason: string },
    ambulanceId?: string,
    newHospitalId?: string,
    reason?: string
  ) => {
    const payload = typeof incidentIdOrPayload === 'string'
      ? { incidentId: incidentIdOrPayload, ambulanceId: ambulanceId!, newHospitalId: newHospitalId!, reason: reason! }
      : incidentIdOrPayload;
    return fetchJSON<{ success: boolean; message: string }>('/dispatch/reroute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getIncidentTimeline: (incidentId: string) =>
    fetchJSON<AuditLogEntry[]>(`/dispatch/incident/${incidentId}/timeline`),

  // Admin Command Center
  getAdminHealth: () => fetchJSON<SystemHealthReport>('/admin/health'),

  getAdminErrors: (severity?: string, resolved?: boolean) => {
    let url = '/admin/errors';
    const params = new URLSearchParams();
    if (severity) params.append('severity', severity);
    if (resolved !== undefined) params.append('resolved', String(resolved));
    if (params.toString()) url += `?${params.toString()}`;
    return fetchJSON<SystemErrorRecord[]>(url);
  },

  resolveAdminError: (errorId: string) =>
    fetchJSON<{ success: boolean; message: string }>(`/admin/errors/${errorId}/resolve`, { method: 'PATCH' }),

  getAdminAudit: () => fetchJSON<AuditLogEntry[]>('/admin/audit'),

  getAdminStats: () => fetchJSON<any>('/admin/stats'),

  getAdminFleet: () => fetchJSON<Ambulance[]>('/admin/ambulances'),

  getAdminHospitals: () => fetchJSON<Hospital[]>('/admin/hospitals'),

  getAdminUsers: () => fetchJSON<any[]>('/admin/users'),

  activateAdminUser: (
    userId: string,
    data: { isActive?: boolean; role?: string; ambulanceId?: string; hospitalId?: string; paramedicId?: string }
  ) =>
    fetchJSON<{ success: boolean; message: string; data: any }>(`/admin/users/${userId}/activate`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  createAdminUser: (userData: {
    username: string;
    password: string;
    role: string;
    email?: string;
    phone?: string;
    ambulanceId?: string;
    hospitalId?: string;
    paramedicId?: string;
    isActive?: boolean;
  }) =>
    fetchJSON<{ success: boolean; message: string; data: any }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(userData),
    }),

  deleteAdminUser: (userId: string) =>
    fetchJSON<{ success: boolean; message: string }>(`/admin/users/${userId}`, {
      method: 'DELETE',
    }),

  // Stage 3A additions
  clinicalScore: (payload: any) => fetchJSON<any>('/clinical/score', { method: 'POST', body: JSON.stringify(payload) }),
  predictVision: (payload: { imageBase64: string }) => fetchJSON<any>('/predict/vision', { method: 'POST', body: JSON.stringify(payload) }),
  triageVoice: (payload: { transcript: string; lang: string }) => fetchJSON<any>('/triage/voice', { method: 'POST', body: JSON.stringify(payload) }),

  sosDedup: (payload: any) => fetchJSON<any>('/sos', { method: 'POST', body: JSON.stringify(payload) }),
  searchPlaces: (q: string) =>
    fetchJSON<Array<{ name: string; label: string; state: string; latitude: number; longitude: number; source: string }>>(
      `/places/search?q=${encodeURIComponent(q)}`
    ),

  bedHoldConfirm: (holdId: string) => fetchJSON<any>(`/bed-holds/${holdId}/confirm`, { method: 'POST' }),
  bedHoldDivert: (holdId: string, reason: string) => fetchJSON<any>(`/bed-holds/${holdId}/divert`, { method: 'POST', body: JSON.stringify({ reason }) }),

  preauth: (payload: { type: 'PM_RAHAT' | 'AAROGYASRI' | 'ABHA'; incidentId: string; amount?: number }) =>
    fetchJSON<any>('/preauth', { method: 'POST', body: JSON.stringify(payload) }),

  sbarCreate: (payload: { incidentId: string; content: string }) => fetchJSON<{ id: string; sha256: string }>('/sbar', { method: 'POST', body: JSON.stringify(payload) }),
  sbarVerify: (sbarId: string, hash: string) => fetchJSON<{ valid: boolean }>(`/sbar/${sbarId}/verify`, { method: 'POST', body: JSON.stringify({ hash }) }),

  offlineSync: (payload: { entries: any[] }) => fetchJSON<any>('/offline-sync', { method: 'POST', body: JSON.stringify(payload) }),
};
