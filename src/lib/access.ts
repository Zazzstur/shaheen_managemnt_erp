export function isOfficeAccount(user: { role: string }): boolean {
  return user.role === "admin" || user.role === "super_admin";
}

export function isSchoolAdmin(user: {
  role: string;
  staffRole?: string;
}): boolean {
  return isOfficeAccount(user) || user.staffRole === "data_entry";
}

export function canViewSchoolAdmin(user: {
  role: string;
  staffRole?: string;
}): boolean {
  return isSchoolAdmin(user) || user.staffRole === "observer";
}

/** Read-only plans of other teachers. Incharges and the office, not class teachers. */
export function canOpenTeachersMonthlyPlanner(user: {
  role: string;
  staffRole?: string;
}): boolean {
  return canViewSchoolAdmin(user) || user.staffRole === "incharge";
}

const OFFICE_PREFIXES = [
  "/transport",
  "/fuel",
  "/admin/users",
  "/admin/staff",
  "/admin/fees",
  "/admin/discounts",
  "/stock",
  "/expenses",
  "/cash-flow",
  "/weekly",
];

export function isOfficePath(pathname: string) {
  return OFFICE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isStrictSuperAdminPath(href: string | undefined) {
  return href === "/max-marks";
}

export function canOpenNavItem(
  item: {
    href?: string;
    roles: readonly string[];
    staffRoles?: readonly string[];
    alsoStaffRoles?: readonly string[];
  },
  role: string,
  staffRole?: string,
) {
  // Data entry is passed in as super_admin, and observers see every
  // super-admin link. Max marks stays on the real super_admin role only.
  if (isStrictSuperAdminPath(item.href)) {
    return (
      role === "super_admin" &&
      staffRole !== "data_entry" &&
      staffRole !== "observer"
    );
  }
  if (
    staffRole === "data_entry" &&
    item.href !== undefined &&
    isOfficePath(item.href)
  ) {
    return false;
  }
  if (staffRole === "observer") {
    return item.roles.includes("super_admin");
  }
  if (item.staffRoles && role === "teacher") {
    return item.staffRoles.includes(staffRole ?? "");
  }
  if (item.roles.includes(role)) {
    return true;
  }
  return item.alsoStaffRoles?.includes(staffRole ?? "") ?? false;
}
