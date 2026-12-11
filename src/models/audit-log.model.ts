export type AuditEntityType = 'Ride' | 'Booking';

export interface AuditLog {
    id?: number;
    entity_type: AuditEntityType;
    entity_id: number;
    old_status: string | null;
    new_status: string;
    created_at?: string;
    changed_by_id: number;
}

export interface AuditLogWithActor extends AuditLog {
    id: number;
    created_at: string;
    changed_by_name: string;
    changed_by_email: string;
    changed_by_roles: string;
}