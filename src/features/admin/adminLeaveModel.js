export const ADMIN_LEAVE_MODULE = 'Leave Management';
const text = (value) => value === null || value === undefined ? '' : String(value).trim();
const first = (source, keys) => keys.map((key) => source?.[key]).find((value) => text(value)) ?? '';

export function normalizeAdminRequest(record = {}, requestType = 'Leave', index = 0) {
  const id = Number(first(record, ['id', 'Id', 'leaveId', 'LeaveId', 'wfhId', 'WfhId']));
  return {
    id: Number.isInteger(id) && id > 0 ? id : null,
    key: Number.isInteger(id) && id > 0 ? `${requestType}-${id}` : `${requestType}-${index}`,
    requestType,
    employeeId: text(first(record, ['employeeId', 'EmployeeId', 'empId'])),
    employeeName: text(first(record, ['employeeName', 'EmployeeName', 'name'])) || 'Name unavailable',
    leaveType: requestType === 'WFH' ? 'Work From Home' : text(first(record, ['leaveType', 'LeaveType', 'type'])),
    fromDate: text(first(record, ['fromDate', 'FromDate', 'startDate', 'StartDate'])),
    toDate: text(first(record, ['toDate', 'ToDate', 'endDate', 'EndDate'])),
    reason: text(first(record, ['reason', 'Reason', 'description'])),
    submittedDate: text(first(record, ['appliedDate', 'AppliedDate', 'createdAt', 'CreatedAt'])),
    status: text(first(record, ['status', 'Status'])) || 'Pending',
    approvalRemark: text(first(record, ['approvalRemarks', 'ApprovalRemarks', 'approvalRemark'])),
    hasAttachment: Boolean(first(record, ['attachmentFileName', 'AttachmentFileName', 'fileName'])),
  };
}

export function normalizeAdminRequestResponse(response, requestType) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  if (!source) return { valid: false, requests: [] };
  return { valid: true, requests: source.map((item, index) => normalizeAdminRequest(item, requestType, index)) };
}

export const isPendingRequest = (request) => text(request?.status).toLowerCase() === 'pending';
export const canMutateRequest = (request, canEdit) => Boolean(canEdit && request?.id && isPendingRequest(request));

export function getRequestStatusGroup(status) {
  const value = text(status).toLowerCase();
  if (value === 'pending') return 'Pending';
  if (value.startsWith('approved') || value.startsWith('approveas')) return 'Approved';
  if (value.startsWith('rejected') || value === 'reject') return 'Rejected';
  if (value.startsWith('cancelled') || value.startsWith('canceled')) return 'Cancelled';
  return text(status);
}

export function filterAdminRequests(requests, type, status) {
  return requests.filter((request) =>
    (type === 'All' || request.requestType === type) &&
    (status === 'All' || getRequestStatusGroup(request.status) === status)
  );
}
