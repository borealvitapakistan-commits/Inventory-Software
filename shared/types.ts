export type Values = Record<string, any>;
export type Errors = Record<string, string>; // field name -> message; "" is for the whole form
export type RowErrors = Record<number, Errors>;

interface Saved { id: string; created_at: string; updated_at: string }
export interface Product extends Saved {
  item_name: string; item_kind: string; item_code: string; unit_of_measure: string; reorder_level: string;
  unit_price: string; brand_id: string; category: string; vendor_name: string; notes: string; is_active: boolean;
}
export interface Lot extends Saved { item_id: string; lot_code: string; expiry_date: string | null }
export interface Location extends Saved { location_name: string }
/** Never edited or deleted: stock is the sum of these. */
export interface Movement {
  id: string; created_at: string; item_id: string; lot_id: string | null; location_id: string | null;
  movement_type: string; quantity_delta: string; quantity_before: string; quantity_after: string; reason: string;
}
export interface Activity {
  activity: string; start_time: string; end_time: string | null; cleaned_by: string; checked_by: string; remarks: string;
}
export interface Reading {
  reading_time: string; temperature_c: string | null; humidity_percent: string | null; recorded_by: string;
  verified_by: string; remarks: string;
}
export interface CleaningLog extends Saved {
  room: string; log_date: string; reviewed_by: string; reviewed_on: string | null; review_signed: boolean;
  activities: Activity[]; readings: Reading[];
}
export interface Brand extends Saved {
  name: string; short_name: string; contact_name: string; phone: string; email: string; website: string;
  address_line_1: string; address_line_2: string; city: string; province: string; country: string;
  brand_color: string; notes: string; is_company: boolean; logo: string;
}
export interface Database {
  version: number; // goes up with every save
  items: Product[]; lots: Lot[]; locations: Location[]; movements: Movement[]; cleaning_logs: CleaningLog[]; brands: Brand[];
  done: string[]; // the last saves, so that sending one twice counts once
}
export const emptyDatabase = (): Database => ({
  version: 0, items: [], lots: [], locations: [], movements: [], cleaning_logs: [], brands: [], done: [],
});
