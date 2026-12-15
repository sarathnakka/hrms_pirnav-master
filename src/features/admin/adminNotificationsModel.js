export const ADMIN_NOTIFICATIONS_MODULE = 'Notifications';

const text = (value) => value === null || value === undefined ? '' : String(value).trim();

export function normalizeAdminNotificationsResponse(response) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  if (!source) return { valid: false, notifications: [] };
  const notifications = source.map((record) => {
    const id = Number(record?.id ?? record?.Id);
    return {
      id: Number.isInteger(id) && id > 0 ? id : null,
      title: text(record?.title ?? record?.Title) || 'Notification',
      message: text(record?.message ?? record?.Message ?? record?.description),
      isRead: (record?.isRead ?? record?.IsRead) === true,
      createdAt: text(record?.createdAt ?? record?.CreatedAt),
      type: text(record?.type ?? record?.Type),
    };
  }).filter((item) => item.id);
  return { valid: notifications.length === source.length, notifications };
}

export function getSafeAdminNotificationTarget(notification, canView) {
  const type = text(notification?.type).toLowerCase();
  if (type.includes('leave') && canView('Leave Management')) return 'AdminLeave';
  if (type.includes('attendance') && canView('Attendance')) return 'AdminAttendance';
  if (type.includes('employee') && canView('Employees')) return 'AdminEmployees';
  return '';
}
