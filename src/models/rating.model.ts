export interface Rating {
    id?: number;
    value: number; // 1 to 5
    comment?: string | null;
    ride_id: number;
    passenger_id: number;
    driver_id: number;
}

export interface RatingWithDetails extends Rating {
    id: number;
    comment: string | null;
    passenger_name: string;
    driver_name: string;
    origin: string;
    destination: string;
    departure: string;
}