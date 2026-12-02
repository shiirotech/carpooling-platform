export interface Vehicle {
    id?: number;
    make: string;
    model: string;
    plate_number: string;
    seats: number;
    user_id: number;
    is_deleted?: number;
}