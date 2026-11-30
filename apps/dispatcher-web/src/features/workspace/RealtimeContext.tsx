import { createContext } from 'react';
import type { RealtimeEventsClient } from '@project-fleet/api-client';
export const RealtimeContext = createContext<RealtimeEventsClient | null>(null);
