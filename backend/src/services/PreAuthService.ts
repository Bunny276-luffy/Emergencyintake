import { logger } from '../utils/logger';

export type PreAuthScheme = 'PM_RAHAT' | 'AAROGYASRI' | 'ABHA';

export interface PreAuthRequest {
  incidentId: string;
  patientId: string;
  scheme: PreAuthScheme;
  amountInr?: number;
}

export interface PreAuthResult {
  incidentId: string;
  scheme: PreAuthScheme;
  status: 'PRE_CLEARED' | 'PENDING' | 'NOT_ELIGIBLE';
  referenceId: string;
  erPrepChecklist: string[];
  message: string;
}

const PM_RAHAT_LIMIT = 150000;

const CHECKLISTS: Record<string, string[]> = {
  trauma: ['Cath Lab', 'O-Neg Blood'],
  stroke: ['Stroke CT'],
  cardiac: ['Cath Lab'],
};

export class PreAuthService {
  private records: Map<string, PreAuthResult> = new Map();

  public preClear(req: PreAuthRequest): PreAuthResult {
    let status: PreAuthResult['status'] = 'PRE_CLEARED';
    let checklist: string[] = [];
    if (req.scheme === 'PM_RAHAT') {
      const amt = req.amountInr ?? PM_RAHAT_LIMIT;
      if (amt > PM_RAHAT_LIMIT) status = 'NOT_ELIGIBLE';
      checklist = ['Cath Lab', 'O-Neg Blood'];
    } else if (req.scheme === 'AAROGYASRI') {
      checklist = ['Cath Lab', 'Stroke CT'];
    } else if (req.scheme === 'ABHA') {
      // emergency profile pre-clearance
      checklist = ['Stroke CT', 'O-Neg Blood'];
    }
    const result: PreAuthResult = {
      incidentId: req.incidentId,
      scheme: req.scheme,
      status,
      referenceId: `${req.scheme}-${req.incidentId}`,
      erPrepChecklist: checklist,
      message: status === 'PRE_CLEARED' ? 'Pre-cleared' : 'Not eligible',
    };
    this.records.set(result.referenceId, result);
    logger.info(`[PREAUTH] ${result.referenceId} ${status}`);
    return result;
  }

  public getChecklist(condition: string): string[] {
    return CHECKLISTS[condition] ?? [];
  }

  public getResult(referenceId: string): PreAuthResult | undefined {
    return this.records.get(referenceId);
  }
}

export const preAuthService = new PreAuthService();