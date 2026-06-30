export type Role = "dispatcher" | "logist" | "driver" | "shift";

export type Priority = "urgent" | "planned";

export type OperationType =
  | "morgue_pickup"
  | "home_carryout"
  | "cemetery_procession"
  | "cremation_transit";

export type BodySize = "standard" | "xl";

export type OrderStatus =
  | "queue"
  | "reassignment"
  | "pending_driver"
  | "assigned"
  | "departed"
  | "arrived"
  | "completed";

export type VehicleStatus = "free" | "busy" | "sanitation" | "offline" | "repair";

export type Order = {
  id: string;
  priority: Priority;
  operation: OperationType;
  size: BodySize;
  date: string;
  startTime: string;
  endTime: string;
  pickup: string;
  dropoff: string;
  clientName: string;
  phone: string;
  comment: string;
  status: OrderStatus;
  vehicleId?: number;
  reassignmentReason?: string;
};

export type Vehicle = {
  id: number;
  model: string;
  plate: string;
  status: VehicleStatus;
  driverId?: string;
};

export type Driver = {
  id: string;
  name: string;
  phone: string;
  lastVehicleId: number;
};

export type DriverSession = {
  driverId: string;
  activeVehicleId?: number;
};

export type OrderForm = {
  priority: Priority;
  date: string;
  startTime: string;
  pickup: string;
  dropoff: string;
  clientName: string;
  phone: string;
  size: BodySize;
  operation: OperationType;
  comment: string;
};
