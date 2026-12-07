import type { ServiceId } from '../../../services/booking';
// One colour per service, the same everywhere in the admin: the dots on Today and
// Payments, the money report's charts. Muted, so they sit well together in both themes.
export const SERVICE_COLOR: Record<ServiceId, string> = {
    chat: '#7C5CC4', call: '#3E7CC9', meetup: '#2E9E6A', newyear: '#D98E2B',
    '3card': '#C8578F', '5card': '#2A9DA6', payl: '#9A93A8',
    event: '#C0663A', zodiac: '#5B6FB8', bundle: '#6A8FB5', other: '#8C7B6B',
};
export const colorFor = (id?: string) => (id && SERVICE_COLOR[id as ServiceId]) || '#B5AEC4';
