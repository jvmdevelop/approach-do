import type { BookingCategory, BookingService, BookingServices, Slot } from "../../../shared/api/types";

const DAY_PARTS = [
  { key: "morning", from: 0, to: 12 },
  { key: "afternoon", from: 12, to: 17 },
  { key: "evening", from: 17, to: 24 },
] as const;

export type ServiceFilter = { search: string; categoryId: number | null };
export type ServiceGroup = { category: BookingCategory; items: BookingService[] };

export const NO_FILTER: ServiceFilter = { search: "", categoryId: null };

function normalize(value: string) {
  return value.toLowerCase().replace(/ё/g, "е");
}

export function groupServices({ categories, services }: BookingServices): ServiceGroup[] {
  const known = new Set(categories.map((category) => category.id));
  const groups = categories.map((category) => ({
    category,
    items: services.filter((service) => service.cat_id === category.id),
  }));
  const rest = {
    category: { id: -1, name: "", branch_id: 0 },
    items: services.filter((service) => !known.has(service.cat_id)),
  };
  return [...groups, rest].filter((group) => group.items.length > 0);
}

export function filterGroups(groups: ServiceGroup[], { search, categoryId }: ServiceFilter): ServiceGroup[] {
  const query = normalize(search.trim());
  return groups
    .filter((group) => categoryId === null || group.category.id === categoryId)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => normalize(`${item.name} ${group.category.name}`).includes(query)),
    }))
    .filter((group) => group.items.length > 0);
}

export function groupSlots(slots: Slot[]) {
  return DAY_PARTS.map(({ key, from, to }) => ({
    key,
    slots: slots.filter((slot) => {
      const hour = parseInt(slot.from_time, 10);
      return hour >= from && hour < to;
    }),
  })).filter((part) => part.slots.length > 0);
}
