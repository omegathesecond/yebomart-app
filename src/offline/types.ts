import type { Product, SyncContext } from '@/types';
export interface DeviceProduct { key: string; scope: string; id: string; product: Product; }
export interface DevicePhoto { key: string; scope: string; url: string; blob: Blob; updatedAt: number; }
export interface DeviceSession { fingerprint: string; grant: string; publicKey: JsonWebKey; savedAt: number; }
export interface DeviceReceipt { key: string; scope: string; operationId: string; result: unknown; rejected?: string; }
export interface LocalCapture {
  id: string; scope: string; shopId: string; context: SyncContext; shared: boolean;
  photo: Blob; preview: Blob; barcode?: string; name?: string;
  status: 'LOCAL'|'UPLOADING'|'PROCESSING'|'READY'|'FAILED'|'APPROVED';
  pairedOnServer?:boolean; retakeRequired?:boolean; serverStatus?: string; draft?: { name: string; brand: string; packLabel: string; category: string; warnings: string[] };
  processedPhoto?: Blob; error?: string; createdAt: number; updatedAt: number;
}
