import type { ReactNode } from "react";
import type { BookingService, BookingStaff } from "../../../shared/api/types";

export type Step = "service" | "doctor" | "time" | "details" | "confirm";

export type BookingDetails = {
  content: ReactNode;
  validate: () => boolean;
  summary: { label: string; value: string }[];
};

export type BookingPreset = { serviceId: number; staffId: number; date?: string };

export type Choice = { service: BookingService; staff: BookingStaff };
