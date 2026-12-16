import {
  Accessibility, ArrowUpDown, Baby, Bike, Building, Car, Cctv, Clapperboard, Coffee, Dumbbell, Flame, FlameKindling, Footprints, GraduationCap, Hospital,
  Landmark, Leaf, type LucideIcon, ParkingSquare, PawPrint, Plug, ShieldCheck, ShoppingBag, Sparkles, Sun, Trees, Trophy, Utensils, Waves, Wifi, Wind, Wrench, Zap, Droplets, Users, Sofa, Mountain, Fuel, Bus, Plane, Store, Shirt, Gamepad2, Bath, Star,
  Smartphone, Phone, Tv, Route, Flower2, PartyPopper, BookOpen, Briefcase, Flag, Umbrella, Sailboat, BedDouble, CookingPot, Package, DoorOpen, Snowflake, Pill, WashingMachine, Recycle, Sofa as Couch, Ship, Fence, Volleyball, Moon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Keyword → icon. First match wins, so the more specific words come first.
const RULES: [RegExp, LucideIcon][] = [
  [/\bpets?\b|pet-|dog/i, PawPrint],
  [/cycl|bike/i, Bike],
  [/fountain/i, Droplets],
  [/intercom/i, Phone],
  [/smart\s*(home|access|lock)/i, Smartphone],
  [/maid|servant|bed\s*room/i, BedDouble],
  [/wardrobe|closet/i, DoorOpen],
  [/kitchen|appliance/i, CookingPot],
  [/storage|store\s*room/i, Package],
  [/study|library|reading/i, BookOpen],
  [/co-?working|business\s*cent/i, Briefcase],
  [/banquet|party|event/i, PartyPopper],
  [/yoga|meditat/i, Flower2],
  [/golf/i, Flag],
  [/beach/i, Umbrella],
  [/marina|waterfront|yacht/i, Sailboat],
  [/cable\s*tv|satellite|\btv\b/i, Tv],
  [/waste|garbage|recycl/i, Recycle],
  [/sewer|drain/i, Droplets],
  [/boulevard|wide\s*road|roads/i, Route],
  [/air\s*con|hvac|central\s*a\.?c|cool/i, Snowflake],
  [/pharma|clinic/i, Pill],
  [/laundry|dry\s*clean/i, WashingMachine],
  [/balcon/i, DoorOpen],
  [/drawing\s*room|majlis|living/i, Couch],
  [/graveyard|cemetery|eid\s*gah/i, Moon],
  [/prayer\s*room/i, Landmark],
  [/earthquake|seismic/i, ShieldCheck],
  [/volley/i, Volleyball],
  [/fence|boundary\s*wall/i, Fence],
  [/ship|ferry/i, Ship],
  [/pool|swim/i, Waves],
  [/rooftop|sky|terrace|view|hill/i, Mountain],
  [/gym|fitness|workout/i, Dumbbell],
  [/kid|child|play\s*(area|ground)|nursery|day\s*care/i, Baby],
  [/mosque|masjid|prayer/i, Landmark],
  [/park|green|garden|lawn|landscap/i, Trees],
  [/jog|walk|track|trail/i, Footprints],
  [/cycl|bike/i, Bike],
  [/cctv|camera|surveillance/i, Cctv],
  [/secur|gated|guard|24\s*\/\s*7/i, ShieldCheck],
  [/back\s*up|generator|power|electric/i, Zap],
  [/solar|sun/i, Sun],
  [/lift|elevator|escalator/i, ArrowUpDown],
  [/parking|basement/i, ParkingSquare],
  [/car|valet|drive/i, Car],
  [/community|club|hall|centre|center|lounge/i, Users],
  [/commercial|shop|mall|retail|market/i, ShoppingBag],
  [/store|mart|grocery/i, Store],
  [/school|universit|college|education|academ/i, GraduationCap],
  [/hospital|clinic|medical|health|pharma/i, Hospital],
  [/water|filtrat|ro plant/i, Droplets],
  [/gas|fuel|petrol/i, Fuel],
  [/cinema|theat|movie/i, Clapperboard],
  [/\bspa\b|sauna|steam|jacuzzi/i, Bath],
  [/food|restaur|dining|bbq|barbe|cafe|caf[eé]|coffee/i, Utensils],
  [/fire|smoke|sprinkler/i, Flame],
  [/wi-?fi|internet|fib(er|re)/i, Wifi],
  [/sport|court|tennis|squash|cricket|football|futsal|padel|golf/i, Trophy],
  [/game|gaming|arcade|indoor/i, Gamepad2],
  [/\bpets?\b|dog/i, PawPrint],
  [/wheel\s*chair|disab|access/i, Accessibility],
  [/reception|lobby|concierge/i, Sofa],
  [/maint|facility management|housekeep/i, Wrench],
  [/laundry|dry\s*clean/i, Shirt],
  [/air\s*con|hvac|central\s*a\.?c|ventilat/i, Wind],
  [/heat|fireplace/i, FlameKindling],
  [/charg|ev\b/i, Plug],
  [/bus|transport|shuttle|metro/i, Bus],
  [/airport/i, Plane],
  [/eco|environment|tree/i, Leaf],
  [/tower|building|apartment/i, Building],
  [/coffee|tea/i, Coffee],
  [/luxur|premium|smart/i, Sparkles],
];

/** The icon for an amenity's name (anything not recognised gets a star). */
export function amenityIcon(name: string): LucideIcon {
  return RULES.find(([re]) => re.test(name))?.[1] ?? Star;
}

export function AmenityIcon({ name, className }: { name: string; className?: string }) {
  const Icon = amenityIcon(name);
  return <Icon className={cn("size-4 shrink-0", className)} aria-hidden />;
}

/** Amenities as tiles with their icons (project page, previews). */
export function AmenityGrid({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", className)}>
      {items.map((a) => (
        <li key={a} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-navy-900/[0.07] text-navy-900"><AmenityIcon name={a} /></span>
          <span className="min-w-0 leading-tight">{a}</span>
        </li>
      ))}
    </ul>
  );
}
