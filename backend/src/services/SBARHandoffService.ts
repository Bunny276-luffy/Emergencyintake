import { createHash } from 'crypto';
import { logger } from '../utils/logger';

export interface SBARPacket {
  id: string;
  incidentId: string;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  paramedicId: string;
  paramedicSignedAt?: string;
  erClinicianId?: string;
  erSignedAt?: string;
  prevHash: string;
  hash: string;
  verified?: boolean;
}

export interface SBARCreateInput {
  id: string;
  incidentId: string;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  paramedicId: string;
  prevHash?: string;
}

export class SBARHandoffService {
  private packets: Map<string, SBARPacket> = new Map();
  private chainHead: string = 'GENESIS';

  private canonicalJson(packet: Omit<SBARPacket, 'hash'>): string {
    const ordered = {
      id: packet.id,
      incidentId: packet.incidentId,
      situation: packet.situation,
      background: packet.background,
      assessment: packet.assessment,
      recommendation: packet.recommendation,
      paramedicId: packet.paramedicId,
      paramedicSignedAt: packet.paramedicSignedAt,
      erClinicianId: packet.erClinicianId,
      erSignedAt: packet.erSignedAt,
      prevHash: packet.prevHash,
    };
    return JSON.stringify(ordered);
  }

  public createPacket(input: SBARCreateInput): SBARPacket {
    const prevHash = input.prevHash ?? this.chainHead;
    const base: Omit<SBARPacket, 'hash'> = {
      id: input.id,
      incidentId: input.incidentId,
      situation: input.situation,
      background: input.background,
      assessment: input.assessment,
      recommendation: input.recommendation,
      paramedicId: input.paramedicId,
      prevHash,
    };
    const hash = createHash('sha256').update(this.canonicalJson(base)).digest('hex');
    const packet: SBARPacket = { ...base, hash };
    this.packets.set(packet.id, packet);
    this.chainHead = hash;
    logger.info(`[SBAR] Created packet ${packet.id}`);
    return packet;
  }

  public paramedicSign(packetId: string, paramedicId: string): SBARPacket {
    const p = this.packets.get(packetId);
    if (!p) throw new Error('Packet not found');
    if (p.paramedicId !== paramedicId) throw new Error('Paramedic mismatch');
    p.paramedicSignedAt = new Date().toISOString();
    p.hash = createHash('sha256').update(this.canonicalJson(p)).digest('hex');
    this.packets.set(packetId, p);
    this.chainHead = p.hash;
    return p;
  }

  public erSign(packetId: string, erClinicianId: string): SBARPacket {
    const p = this.packets.get(packetId);
    if (!p) throw new Error('Packet not found');
    if (!p.paramedicSignedAt) throw new Error('Paramedic sign-off required first');
    p.erClinicianId = erClinicianId;
    p.erSignedAt = new Date().toISOString();
    p.hash = createHash('sha256').update(this.canonicalJson(p)).digest('hex');
    this.packets.set(packetId, p);
    this.chainHead = p.hash;
    return p;
  }

  public verifyChain(packetId: string): boolean {
    const p = this.packets.get(packetId);
    if (!p) return false;
    const recomputed = createHash('sha256').update(this.canonicalJson(p)).digest('hex');
    return recomputed === p.hash;
  }

  public getPacket(id: string): SBARPacket | undefined {
    return this.packets.get(id);
  }

  public verifyFullChain(): boolean {
    // trivial: all packets verify
    for (const p of this.packets.values()) {
      if (!this.verifyChain(p.id)) return false;
    }
    return true;
  }
}

export const sbarHandoffService = new SBARHandoffService();