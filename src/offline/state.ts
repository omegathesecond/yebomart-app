import { create } from 'zustand';
export const useDeviceStore = create<{
  ready: boolean; refreshing: boolean; lastSyncedAt: number | null;
  connectionError: string | null; photoError: string | null; photosPending: number;
}>(()=>({ ready:false, refreshing:false, lastSyncedAt:null, connectionError:null, photoError:null, photosPending:0 }));
