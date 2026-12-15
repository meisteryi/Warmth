import { useEffect, useState } from 'react';
import { auth, subscribeAuthUser } from '@/lib/firebase';
import { canUseEmotionalRoom } from './client';

export function useEmotionalRoom(room?: string | null) {
  const [approved, setApproved] = useState<{room:string; uid:string}>();
  useEffect(() => {
    let revision = 0;
    const stop = subscribeAuthUser(async user => {
      const current = ++revision;
      setApproved(undefined);
      if (room && user && await canUseEmotionalRoom(room) && revision === current) {
        setApproved({room, uid:user.uid});
      }
    });
    return () => { revision++; stop(); };
  }, [room]);
  return !!approved && approved.room === room && approved.uid === auth.currentUser?.uid;
}
