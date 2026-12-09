import {it,expect} from 'vitest';
import {CameraScanLatch} from './ContinuousBarcodeCamera';
it('counts one presentation once, permits a different product immediately and rearms after leaving view',()=>{
 const latch=new CameraScanLatch();expect(latch.accept('A',1000)).toBe(true);expect(latch.accept('A',1100)).toBe(false);expect(latch.accept('A',5000)).toBe(false);expect(latch.accept('B',5100)).toBe(true);latch.missed(5901);expect(latch.accept('B',6000)).toBe(true);
});
it('does not count a held barcode again merely because payment paused the camera',()=>{
 const latch=new CameraScanLatch();latch.accept('A',1000);latch.resume(9000);latch.missed(9100);expect(latch.accept('A',9200)).toBe(false);
});
