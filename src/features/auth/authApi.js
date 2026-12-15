import { apiClient } from '../../services/apiClient';
import { ACCOUNT_TYPES, normalizeAccountType } from './accountTypes';
import { validateAdminIdentity, validateEmployeeIdentity } from './sessionIdentity';

function toResult(promise, fallbackMessage) {
  return promise
    .then((data) => ({ success: true, data }))
    .catch((error) => ({
      success: false,
      message: error.message || fallbackMessage,
      status: error.status,
      code: error.code,
      data: error.data,
    }));
}

function extractToken(data) {
  return (
    data?.token ||
    data?.jwt ||
    data?.accessToken ||
    data?.jwtToken ||
    data?.result?.token ||
    data?.data?.token ||
    (typeof data === 'string' ? data : null)
  );
}

export async function loginEmployee(email, password) {
  const payload = {
    email: email.trim(),
    password,
  };

  const result = await toResult(
    apiClient.post('/api/User/login', payload, { skipAuth: true }),
    'Invalid credentials or server error.'
  );

  if (!result.success) return result;

  const data = result.data;
  const token = extractToken(data);

  if (!token) {
    return {
      success: false,
      message: 'Login succeeded, but no access token was returned.',
      code: 'MALFORMED_LOGIN_RESPONSE',
    };
  }

  if (!validateEmployeeIdentity(token, data)) {
    return {
      success: false,
      message: 'The Employee identity returned by the server could not be verified.',
      code: 'MALFORMED_LOGIN_RESPONSE',
    };
  }

  return {
    success: true,
    token,
    data,
    user: data,
    accountType: ACCOUNT_TYPES.EMPLOYEE,
  };
}

export const loginUser = loginEmployee;

export async function loginAdmin(email, password) {
  const payload = {
    email: email.trim(),
    password,
  };
  const result = await toResult(
    apiClient.post('/api/Admin/login', payload, { skipAuth: true }),
    'Invalid Admin credentials or server error.'
  );

  if (!result.success) return result;

  const data = result.data;
  const token = extractToken(data);
  if (!token) {
    return {
      success: false,
      message: 'Login succeeded, but no access token was returned.',
      code: 'MALFORMED_LOGIN_RESPONSE',
    };
  }

  const identity = validateAdminIdentity(token, data);
  if (!identity.valid) {
    return {
      success: false,
      message: identity.reason,
      status: 403,
      code: 'MALFORMED_LOGIN_RESPONSE',
    };
  }

  return {
    success: true,
    token,
    data,
    user: identity.user,
    accountType: ACCOUNT_TYPES.ADMIN,
  };
}

const ALTERNATE_LOGIN_MESSAGES = new Set([
  'invalid credentials',
  'invalid credentials.',
  'employee not found.',
]);

function getLoginFailureMessage(result) {
  return String(
    result?.data?.message ??
    result?.data?.Message ??
    result?.message ??
    ''
  ).trim().toLowerCase();
}

export function shouldTryAlternateLogin(result) {
  if (!result || result.success || Number(result.status) !== 401) return false;
  return ALTERNATE_LOGIN_MESSAGES.has(getLoginFailureMessage(result));
}

function getLoginOrder(preferredAccountType) {
  return normalizeAccountType(preferredAccountType) === ACCOUNT_TYPES.ADMIN
    ? [ACCOUNT_TYPES.ADMIN, ACCOUNT_TYPES.EMPLOYEE]
    : [ACCOUNT_TYPES.EMPLOYEE, ACCOUNT_TYPES.ADMIN];
}

export async function loginWithResolvedAccountType(
  email,
  password,
  {
    preferredAccountType = null,
    employeeLogin = loginEmployee,
    adminLogin = loginAdmin,
  } = {}
) {
  const order = getLoginOrder(preferredAccountType);
  const requests = {
    [ACCOUNT_TYPES.EMPLOYEE]: employeeLogin,
    [ACCOUNT_TYPES.ADMIN]: adminLogin,
  };

  for (let index = 0; index < order.length; index += 1) {
    const attemptedAccountType = order[index];
    const result = await requests[attemptedAccountType](email, password);

    if (result.success) return result;

    const canTryAlternate = index === 0 && shouldTryAlternateLogin(result);
    if (!canTryAlternate) {
      if (index === 1 && shouldTryAlternateLogin(result)) {
        return {
          success: false,
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
          attemptedAccountType,
        };
      }

      return { ...result, attemptedAccountType };
    }
  }

  return {
    success: false,
    status: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'Invalid email or password.',
  };
}

export async function getRoles() {
  const result = await toResult(apiClient.get('/api/Roles', { skipAuth: true }), 'Failed to fetch roles.');
  if (!result.success) return result;

  const data = result.data;
  let rolesList = [];
  if (Array.isArray(data)) {
    rolesList = data;
  } else if (Array.isArray(data?.data)) {
    rolesList = data.data;
  } else if (Array.isArray(data?.result)) {
    rolesList = data.result;
  }

  return {
    success: true,
    data: rolesList,
    raw: data,
  };
}

export async function registerUser(firstName, lastName, email, password, confirmPassword, role = '') {
  const payload = {
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email.trim(),
    password,
    confirmPassword,
  };

  if (role) {
    payload.role = typeof role === 'object' ? (role.name || role.roleName || role.id) : role;
    if (typeof role === 'object' && role.id) {
      payload.roleId = role.id;
    }
  }

  return toResult(
    apiClient.post('/api/User/register', payload, { skipAuth: true }),
    'Registration failed. Please try again.'
  );
}

export async function forgotPassword(email) {
  const result = await toResult(
    apiClient.post('/api/User/forgot-password', { email: email.trim() }, { skipAuth: true }),
    'Failed to request password reset. Please try again.'
  );

  return {
    ...result,
    message: result.success
      ? result.data?.message || 'OTP has been sent to your email address.'
      : result.message,
  };
}

export async function verifyOtp(email, otp) {
  const result = await toResult(
    apiClient.post('/api/User/verify-otp', {
      email: email.trim(),
      otp: otp.trim(),
    }, { skipAuth: true }),
    'Invalid or expired OTP. Please try again.'
  );

  return {
    ...result,
    message: result.success
      ? result.data?.message || 'OTP verified successfully.'
      : result.message,
  };
}

export async function resetPassword(password, confirmPassword, email = '') {
  const payload = { password, confirmPassword };
  if (email) {
    payload.email = email.trim();
  }

  const result = await toResult(
    apiClient.post('/api/User/reset-password', payload, { skipAuth: true }),
    'Failed to reset password. Please try again.'
  );

  return {
    ...result,
    message: result.success
      ? result.data?.message || 'Password has been reset successfully.'
      : result.message,
  };
}
