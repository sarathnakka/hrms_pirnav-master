export const ADMIN_PHASE4_MODULES = Object.freeze({
  DEPARTMENTS: 'Departments',
  TEAMS: 'Teams',
  HOLIDAYS: 'Holidays',
  CLIENTS: 'Clients',
  PROJECTS: 'Projects',
  ASSETS: 'Assets',
  TICKETS: 'All Tickets',
  ONBOARDING: 'Onboarding List',
});

export const PHASE4_PAGE_SIZE = 12;
const text = (value) => value === null || value === undefined ? '' : String(value).trim();
const first = (record, keys) => {
  for (const key of keys) if (text(record?.[key])) return text(record[key]);
  return '';
};
const numberId = (record, keys) => {
  const value = Number(first(record, keys));
  return Number.isInteger(value) && value > 0 ? value : null;
};

export function dateOnly(value) {
  const raw = text(value);
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : raw;
}

const normalizers = {
  departments: (record) => ({
    id: numberId(record, ['id', 'Id']), code: first(record, ['department_Id', 'Department_Id']),
    title: first(record, ['departmentName', 'DepartmentName']) || 'Department',
    subtitle: first(record, ['departmentHead', 'DepartmentHead']), status: first(record, ['status', 'Status']),
    fields: [['Department ID', first(record, ['department_Id', 'Department_Id'])], ['Head', first(record, ['departmentHead', 'DepartmentHead'])], ['Building', first(record, ['building', 'Building'])], ['Members', first(record, ['membersCount', 'MembersCount'])], ['Status', first(record, ['status', 'Status'])]],
  }),
  teams: (record) => ({
    id: numberId(record, ['id', 'Id', 'teamId', 'TeamId']), title: first(record, ['teamName', 'TeamName']) || 'Team',
    subtitle: first(record, ['teamNumber', 'TeamNumber']), status: first(record, ['engagementType', 'EngagementType']),
    fields: [['Team number', first(record, ['teamNumber', 'TeamNumber'])], ['Reporting manager', first(record, ['reportingManager', 'ReportingManager', 'reportingManagerName'])], ['Project', first(record, ['projectName', 'ProjectName'])], ['Engagement', first(record, ['engagementType', 'EngagementType'])], ['Members', first(record, ['totalMembers', 'TotalMembers', 'membersCount'])], ['Reporting days', first(record, ['reportingDays', 'ReportingDays'])], ['Weekly off', first(record, ['weeklyOffDays', 'WeeklyOffDays'])]],
  }),
  holidays: (record) => ({
    id: numberId(record, ['id', 'Id']), title: first(record, ['holiday_Name', 'Holiday_Name', 'holidayName']) || 'Holiday',
    subtitle: dateOnly(first(record, ['holiday_Date', 'Holiday_Date', 'date'])), status: first(record, ['type', 'Type']),
    fields: [['Date', dateOnly(first(record, ['holiday_Date', 'Holiday_Date', 'date']))], ['Day', first(record, ['day', 'Day'])], ['Type', first(record, ['type', 'Type'])]],
  }),
  clients: (record) => ({
    id: numberId(record, ['id', 'Id']), detailId: first(record, ['client_Name', 'Client_Name', 'clientName']),
    title: first(record, ['client_Name', 'Client_Name', 'clientName']) || 'Client', subtitle: first(record, ['location', 'Location']), status: '',
    fields: [['Email', first(record, ['email', 'Email'])], ['Phone', first(record, ['phone', 'Phone'])], ['Location', first(record, ['location', 'Location'])], ['Active projects', first(record, ['active_Projects', 'Active_Projects'])], ['Description', first(record, ['description', 'Description'])]],
  }),
  projects: (record) => ({
    id: numberId(record, ['id', 'Id']), detailId: first(record, ['project_Id', 'Project_Id', 'projectId']),
    title: first(record, ['project_Name', 'Project_Name', 'projectName']) || 'Project', subtitle: first(record, ['client', 'Client']), status: first(record, ['status', 'Status']),
    fields: [['Project ID', first(record, ['project_Id', 'Project_Id'])], ['Client', first(record, ['client', 'Client'])], ['Start date', dateOnly(first(record, ['start_Date', 'Start_Date']))], ['End date', dateOnly(first(record, ['end_Date', 'End_Date']))], ['Team members', first(record, ['team_Members', 'Team_Members'])], ['Status', first(record, ['status', 'Status'])]],
  }),
  assets: (record) => ({
    id: numberId(record, ['id', 'Id']), title: first(record, ['assetName', 'AssetName']) || 'Asset',
    subtitle: first(record, ['serialNo', 'SerialNo']), status: first(record, ['status', 'Status']),
    fields: [['Serial number', first(record, ['serialNo', 'SerialNo'])], ['Type', first(record, ['assetType', 'AssetType', 'category'])], ['Assigned employee', first(record, ['assignedTo', 'AssignedTo'])], ['Purchase date', dateOnly(first(record, ['purchaseDate', 'PurchaseDate']))], ['Status', first(record, ['status', 'Status'])], ['Description', first(record, ['description', 'Description'])]],
  }),
  tickets: (record) => ({
    id: numberId(record, ['id', 'Id', 'ticketId', 'TicketId']), title: first(record, ['title', 'Title']) || 'Ticket',
    subtitle: first(record, ['ticketNumber', 'TicketNumber', 'category', 'Category']), status: first(record, ['status', 'Status']),
    fields: [['Description', first(record, ['description', 'Description'])], ['Category', first(record, ['category', 'Category'])], ['Priority', first(record, ['priority', 'Priority'])], ['Assigned to', first(record, ['assignedToName', 'AssignedToName', 'assignedTo'])], ['Due date', dateOnly(first(record, ['dueDate', 'DueDate']))], ['Status', first(record, ['status', 'Status'])], ['Attachment', first(record, ['attachmentFileName', 'AttachmentFileName']) ? 'Available (preview unavailable)' : 'Unavailable']],
  }),
  onboarding: (record) => ({
    id: first(record, ['onboardingId', 'OnboardingId']), title: first(record, ['fullName', 'FullName']) || 'Candidate',
    subtitle: first(record, ['email', 'Email']), status: first(record, ['status', 'Status']),
    fields: [['Onboarding ID', first(record, ['onboardingId', 'OnboardingId'])], ['Email', first(record, ['email', 'Email'])], ['Status', first(record, ['status', 'Status'])], ['Created', dateOnly(first(record, ['createdOn', 'CreatedOn']))], ['Personal information', (record?.hasPersonalInfo ?? record?.HasPersonalInfo) === true ? 'Submitted' : 'Not submitted'], ['Account registration', (record?.isRegistered ?? record?.IsRegistered) === true ? 'Registered' : 'Not registered']],
  }),
};

export function normalizePhase4Response(response, kind) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  const normalize = normalizers[kind];
  if (!source || !normalize) return { valid: false, items: [] };
  const items = source.map(normalize).filter((item) => item.id !== null && item.id !== '');
  return { valid: items.length === source.length, items };
}

export function normalizePhase4Details(response, kind) {
  const normalize = normalizers[kind];
  if (!response || typeof response !== 'object' || Array.isArray(response) || !normalize) return null;
  return normalize(response);
}

export function filterPhase4Items(items, search, status) {
  const query = text(search).toLowerCase();
  const statusQuery = text(status).toLowerCase();
  return items.filter((item) => (!query || `${item.title} ${item.subtitle} ${item.id}`.toLowerCase().includes(query)) && (!statusQuery || statusQuery === 'all' || item.status.toLowerCase() === statusQuery));
}

export function paginatePhase4Items(items, page) {
  const totalPages = Math.max(1, Math.ceil(items.length / PHASE4_PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  return { items: items.slice((currentPage - 1) * PHASE4_PAGE_SIZE, currentPage * PHASE4_PAGE_SIZE), currentPage, totalPages, total: items.length };
}
