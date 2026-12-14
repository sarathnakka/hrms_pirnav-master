export const ADMIN_EMPLOYEES_MODULE = 'Employees';
export const EMPLOYEE_PAGE_SIZE = 12;

const text = (value) => value === null || value === undefined ? '' : String(value).trim();
const first = (source, keys) => {
  for (const key of keys) {
    const value = source?.[key];
    if (text(value)) return text(value);
  }
  return '';
};

export function normalizeAdminEmployee(record = {}) {
  const employeeId = first(record, ['employee_id', 'employee_Id', 'employeeId', 'EmployeeId']);
  const fullName = first(record, ['name', 'employeeName', 'fullName', 'FullName']) ||
    [first(record, ['firstName', 'FirstName']), first(record, ['lastName', 'LastName'])]
      .filter(Boolean).join(' ');
  return {
    employeeId,
    fullName: fullName || 'Name unavailable',
    email: first(record, ['email', 'Email']),
    department: first(record, ['department', 'Department', 'dept']),
    designation: first(record, ['designation', 'Designation']),
    role: first(record, ['roleName', 'RoleName', 'role', 'Role']),
    reportingManager: first(record, ['reportingManager', 'ReportingManager', 'managerName']),
    status: first(record, ['status', 'Status', 'employeeStatus', 'EmployeeStatus']),
    profileImage: first(record, ['profileImage', 'ProfileImage', 'profileImageUrl']),
  };
}

export function normalizeAdminEmployeesResponse(response) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  if (!source) return { valid: false, employees: [] };
  const employees = source.map(normalizeAdminEmployee).filter((item) => item.employeeId);
  return { valid: employees.length === source.length, employees };
}

export function filterAdminEmployees(employees, filters = {}) {
  const query = text(filters.search).toLowerCase();
  const status = text(filters.status).toLowerCase();
  const department = text(filters.department).toLowerCase();
  const role = text(filters.role).toLowerCase();
  return (Array.isArray(employees) ? employees : []).filter((employee) => {
    const searchText = [employee.fullName, employee.employeeId, employee.email].join(' ').toLowerCase();
    return (!query || searchText.includes(query)) &&
      (!status || status === 'all' || employee.status.toLowerCase() === status) &&
      (!department || department === 'all' || employee.department.toLowerCase() === department) &&
      (!role || role === 'all' || employee.role.toLowerCase() === role);
  });
}

export function paginateAdminCollection(items, page, pageSize = EMPLOYEE_PAGE_SIZE) {
  const safePage = Math.max(1, Number(page) || 1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(safePage, totalPages);
  return {
    items: items.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    currentPage,
    totalPages,
    total: items.length,
  };
}

export function normalizeAdminEmployeeDetails(response) {
  const employee = response?.employee ?? response?.Employee;
  if (!employee || typeof employee !== 'object') return { valid: false, details: null };
  const summary = normalizeAdminEmployee(employee);
  if (!summary.employeeId) return { valid: false, details: null };
  return {
    valid: true,
    details: {
      ...summary,
      phone: first(employee, ['phoneNumber', 'PhoneNumber', 'phone', 'Phone']),
      joiningDate: first(employee, ['joiningDate', 'JoiningDate']),
      employmentType: first(employee, ['employmentType', 'EmploymentType']),
      team: first(employee, ['teamName', 'TeamName']),
      shift: first(employee, ['shiftName', 'ShiftName']),
    },
  };
}
