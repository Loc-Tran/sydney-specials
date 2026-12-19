import type { CuisineId } from './cuisines';

export type Category = 'happy-hour' | 'drinks' | 'breakfast' | 'lunch' | 'dinner' | 'other';

export interface Venue {
  id: string; // OSM id, e.g. "node/123"
  name: string;
  lat: number;
  lon: number;
  website: string;
  type: string; // restaurant | cafe | pub | bar | fast_food
  cuisine?: string; // raw OSM tag
  cuisines?: CuisineId[]; // classified groups
  suburb?: string;
  address?: string;
}

export interface Special {
  id: string;
  venueId: string;
  title: string;
  details?: string;
  price?: number;
  discount?: string;
  days: number[]; // 0 = Sunday ... 6 = Saturday; empty = not stated
  time?: string;
  category: Category;
  sourceUrl: string;
  method: 'heuristic' | 'ai';
  firstSeen: string;
  lastSeen: string;
}

export interface PublicSpecial extends Omit<Special, 'venueId'> {
  venue: Venue;
}

export interface SpecialsFile {
  generatedAt: string;
  venuesTracked: number;
  venuesChecked: number;
  specials: PublicSpecial[];
}
