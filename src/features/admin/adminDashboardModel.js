function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(source, key) {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function optionalNumber(source, key) {
  if (!hasOwn(source, key)) return { valid: true, value: null };
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? { valid: true, value }
    : { valid: false, value: null };
}

function optionalArray(source, key, mapper) {
  if (!hasOwn(source, key)) return { valid: true, value: null };
  if (!Array.isArray(source[key])) return { valid: false, value: null };

  const value = source[key].map(mapper);
  return value.every(Boolean)
    ? { valid: true, value }
    : { valid: false, value: null };
}

function requiredText(value) {
  const normalized = value === null || value === undefined ? '' : String(value).trim();
  return normalized || null;
}

function normalizeActivity(item, index) {
  if (!isRecord(item)) return null;
  const activity = requiredText(item.activity);
  const time = requiredText(item.time);
  if (!activity || !time) return null;
  return { id: `${activity}-${time}-${index}`, activity, time };
}

function normalizeHoliday(item, index) {
  if (!isRecord(item)) return null;
  const holidayName = requiredText(item.holidayName);
  const date = requiredText(item.date);
  if (!holidayName || !date) return null;
  return { id: `${holidayName}-${date}-${index}`, holidayName, date };
}

export function normalizeAdminDashboardResponse(response) {
  if (!isRecord(response)) return { valid: false, data: null };

  const totalEmployees = optionalNumber(response, 'totalEmployees');
  const totalDepartments = optionalNumber(response, 'totalDepartments');
  const activeProjects = optionalNumber(response, 'activeProjects');
  const attendancePercentage = optionalNumber(response, 'attendancePercentage');
  const recentActivities = optionalArray(response, 'recentActivities', normalizeActivity);
  const upcomingHolidays = optionalArray(response, 'upcomingHolidays', normalizeHoliday);
  const fields = [
    totalEmployees,
    totalDepartments,
    activeProjects,
    attendancePercentage,
    recentActivities,
    upcomingHolidays,
  ];
  const hasKnownField = [
    'totalEmployees',
    'totalDepartments',
    'activeProjects',
    'attendancePercentage',
    'recentActivities',
    'upcomingHolidays',
  ].some((key) => hasOwn(response, key));

  if (!hasKnownField || fields.some((field) => !field.valid)) {
    return { valid: false, data: null };
  }

  return {
    valid: true,
    data: {
      totalEmployees: totalEmployees.value,
      totalDepartments: totalDepartments.value,
      activeProjects: activeProjects.value,
      attendancePercentage: attendancePercentage.value,
      recentActivities: recentActivities.value,
      upcomingHolidays: upcomingHolidays.value,
    },
  };
}

export function normalizeAdminAttendanceResponse(response) {
  if (!isRecord(response)) return { valid: false, data: null };

  const totalEmployees = optionalNumber(response, 'totalEmployees');
  const present = optionalNumber(response, 'present');
  const late = optionalNumber(response, 'late');
  const onLeave = optionalNumber(response, 'onLeave');
  const absent = optionalNumber(response, 'absent');
  const fields = [totalEmployees, present, late, onLeave, absent];
  const hasKnownField = ['totalEmployees', 'present', 'late', 'onLeave', 'absent']
    .some((key) => hasOwn(response, key));

  if (!hasKnownField || fields.some((field) => !field.valid)) {
    return { valid: false, data: null };
  }

  return {
    valid: true,
    data: {
      totalEmployees: totalEmployees.value,
      present: present.value,
      late: late.value,
      onLeave: onLeave.value,
      absent: absent.value,
    },
  };
}

export function normalizeAdminBirthdaysResponse(response) {
  if (!Array.isArray(response)) return { valid: false, data: null };

  const data = response.map((item, index) => {
    if (!isRecord(item)) return null;
    const employeeId = requiredText(item.employeeId);
    const employeeName = requiredText(item.employeeName);
    const birthday = requiredText(item.birthday);
    const daysRemaining = item.daysRemaining;

    if (
      !employeeId ||
      !employeeName ||
      !birthday ||
      typeof daysRemaining !== 'number' ||
      !Number.isInteger(daysRemaining) ||
      daysRemaining < 0
    ) {
      return null;
    }

    return {
      id: `${employeeId}-${birthday}-${index}`,
      employeeId,
      employeeName,
      birthday,
      daysRemaining,
    };
  });

  if (data.some((item) => !item)) return { valid: false, data: null };
  return { valid: true, data };
}

export function calculatePresentPercentage(attendance) {
  const total = attendance?.totalEmployees;
  const present = attendance?.present;
  if (!Number.isFinite(total) || !Number.isFinite(present) || total < 0 || present < 0) {
    return null;
  }
  if (total === 0) return 0;
  return Math.min(100, Math.max(0, Math.round((present / total) * 100)));
}

export function formatAuthoritativeDate(value, locale) {
  const text = requiredText(value);
  if (!text) return '';

  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return text;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const localDate = new Date(year, month - 1, day);
  if (
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day
  ) {
    return text;
  }

  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(localDate);
}

export function isDashboardSnapshotUseful(snapshot) {
  return Boolean(
    snapshot?.overview ||
    snapshot?.attendance ||
    (Array.isArray(snapshot?.birthdays) && snapshot.birthdays.length > 0)
  );
}

export function mergeAdminDashboardSettledResults(
  current,
  jobs,
  results,
  { preserveFailed = false } = {}
) {
  const data = { ...(current?.data || {}) };
  const errors = { ...(current?.errors || {}) };

  jobs.forEach((job, index) => {
    const result = results[index];
    if (result?.status === 'fulfilled') {
      const normalized = job.normalize(result.value);
      if (normalized.valid) {
        data[job.key] = normalized.data;
        errors[job.key] = '';
      } else {
        if (!preserveFailed) data[job.key] = null;
        errors[job.key] = job.malformedMessage;
      }
      return;
    }

    if (!preserveFailed) data[job.key] = null;
    errors[job.key] = job.errorMessage(result?.reason);
  });

  return { data, errors };
}
