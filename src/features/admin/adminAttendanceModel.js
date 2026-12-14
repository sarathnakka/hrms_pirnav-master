export const ADMIN_ATTENDANCE_MODULE = 'Attendance';
export const ATTENDANCE_PAGE_SIZE = 12;

const text = (value) => value === null || value === undefined ? '' : String(value).trim();
const first = (source, keys) => keys.map((key) => source?.[key]).find((value) => text(value)) ?? '';

export function getLocalDateInput(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeAttendanceRecord(record = {}, index = 0) {
  const employee = record.employee ?? record.Employee ?? {};
  const employeeId = text(first(record, ['employee_Id', 'employeeId', 'EmployeeId', 'id'])) ||
    text(first(employee, ['employee_Id', 'employeeId', 'EmployeeId']));
  return {
    id: employeeId || `attendance-${index}`,
    employeeId,
    employeeName: text(first(record, ['name', 'employeeName', 'fullName'])) ||
      text(first(employee, ['name', 'employeeName', 'fullName'])) || 'Name unavailable',
    department: text(first(record, ['department', 'designation'])) ||
      text(first(employee, ['department', 'designation'])),
    checkIn: text(first(record, ['checkIn', 'checkInTime', 'inTime'])),
    checkOut: text(first(record, ['checkOut', 'checkOutTime', 'outTime'])),
    workingDuration: text(first(record, ['workingHours', 'workingDuration', 'duration'])) ||
      (record?.workingMinutes !== null && record?.workingMinutes !== undefined &&
      record?.workingMinutes !== '' && Number.isFinite(Number(record.workingMinutes))
        ? `${Number(record.workingMinutes)} min` : ''),
    status: text(first(record, ['status', 'Status'])),
    checkInAddress: text(first(record, ['checkInAddress', 'CheckInAddress'])),
    checkOutAddress: text(first(record, ['checkOutAddress', 'CheckOutAddress'])),
  };
}

export function normalizeAdminAttendanceResponse(response) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  if (!source) return { valid: false, records: [] };
  return { valid: true, records: source.map(normalizeAttendanceRecord) };
}

export function summarizeAttendance(records) {
  const summary = { total: records.length, present: 0, absent: 0, late: 0, onLeave: 0 };
  records.forEach((record) => {
    const status = record.status.toLowerCase().replace(/\s+/g, '');
    if (status === 'present') summary.present += 1;
    else if (status === 'absent') summary.absent += 1;
    else if (status === 'late') summary.late += 1;
    else if (status === 'onleave' || status === 'leave') summary.onLeave += 1;
  });
  return summary;
}
