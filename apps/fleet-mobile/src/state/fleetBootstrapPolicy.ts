import type { FleetUser } from '@project-fleet/shared';

/**
 * The demo runtime can expose a fleet snapshot to both driver and logist.
 * Real driver HTTP adapters may narrow that capability to avoid a logist
 * session calling a driver-only bootstrap endpoint.
 */
export const canBootstrapFleetWorkspace = (
  userRole: FleetUser['role'] | null,
  supportedRoles?: readonly FleetUser['role'][],
) => userRole !== null && (supportedRoles?.includes(userRole) ?? true);
