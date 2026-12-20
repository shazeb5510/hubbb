-- HUB Community Platform — Normalized Relational Database Schema (SQLite, 3NF)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) >= 2 AND length(full_name) <= 120),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) <= 254),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Student', 'Professional', 'Entrepreneur', 'Organization', 'Admin')),
  bio TEXT NOT NULL DEFAULT '' CHECK (length(bio) <= 500),
  university_or_org TEXT NOT NULL DEFAULT '' CHECK (length(university_or_org) <= 160),
  skills TEXT NOT NULL DEFAULT '' CHECK (length(skills) <= 300),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_premium INTEGER NOT NULL DEFAULT 0 CHECK (is_premium IN (0, 1)),
  premium_plan TEXT NOT NULL DEFAULT '' CHECK (length(premium_plan) <= 80),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  admin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) >= 2 AND length(name) <= 120),
  category TEXT NOT NULL CHECK (category IN ('students', 'career', 'projects', 'support')),
  description TEXT NOT NULL CHECK (length(trim(description)) >= 5 AND length(description) <= 1000),
  image_url TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=800&q=80',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Note: In Firebase Firestore, communityMemberships also stores verified userName, userEmail, and communityOwnerId so community owners and Admins can inspect who joined each community without extra fan-out reads.
CREATE TABLE IF NOT EXISTS community_memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS internships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) >= 2 AND length(title) <= 140),
  company TEXT NOT NULL CHECK (length(trim(company)) >= 2 AND length(company) <= 140),
  type TEXT NOT NULL CHECK (type IN ('Remote', 'On-site', 'Hybrid')),
  location TEXT NOT NULL DEFAULT '' CHECK (length(location) <= 120),
  stipend TEXT NOT NULL DEFAULT '' CHECK (length(stipend) <= 80),
  description TEXT NOT NULL CHECK (length(trim(description)) >= 5 AND length(description) <= 1500),
  image_url TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=800&q=80',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS premium_internships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) >= 2 AND length(title) <= 140),
  company TEXT NOT NULL CHECK (length(trim(company)) >= 2 AND length(company) <= 140),
  type TEXT NOT NULL CHECK (type IN ('Remote', 'On-site', 'Hybrid')),
  location TEXT NOT NULL DEFAULT '' CHECK (length(location) <= 120),
  stipend TEXT NOT NULL DEFAULT '' CHECK (length(stipend) <= 80),
  description TEXT NOT NULL CHECK (length(trim(description)) >= 5 AND length(description) <= 1500),
  image_url TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=800&q=80',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS internship_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  internship_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cover_note TEXT NOT NULL CHECK (length(trim(cover_note)) >= 5 AND length(cover_note) <= 1500),
  portfolio_url TEXT NOT NULL DEFAULT '' CHECK (length(portfolio_url) <= 300),
  cv_url TEXT NOT NULL DEFAULT '' CHECK (length(cv_url) <= 500),
  cv_file_name TEXT NOT NULL DEFAULT '' CHECK (length(cv_file_name) <= 180),
  cv_mime_type TEXT NOT NULL DEFAULT '' CHECK (cv_mime_type IN ('', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain')),
  cv_file_size INTEGER NOT NULL DEFAULT 0 CHECK (cv_file_size >= 0 AND cv_file_size <= 460800),
  has_cv_file INTEGER NOT NULL DEFAULT 0 CHECK (has_cv_file IN (0, 1)),
  cv_summary TEXT NOT NULL DEFAULT '' CHECK (length(cv_summary) <= 3000),
  cv_method TEXT NOT NULL DEFAULT 'none' CHECK (cv_method IN ('none', 'uploaded', 'link', 'text', 'multiple')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Reviewed', 'Accepted', 'Rejected')),
  is_priority INTEGER NOT NULL DEFAULT 0 CHECK (is_priority IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (internship_id, user_id)
);

-- Mirrors Firestore isolated private subcollection /internshipApplications/{applicationId}/cv/file
CREATE TABLE IF NOT EXISTS application_cv_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL UNIQUE REFERENCES internship_applications(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (length(trim(file_name)) >= 1 AND length(file_name) <= 180),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain')),
  file_size INTEGER NOT NULL CHECK (file_size >= 1 AND file_size <= 460800),
  base64_data TEXT NOT NULL CHECK (length(base64_data) >= 1 AND length(base64_data) <= 620000),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fyp_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) >= 2 AND length(title) <= 160),
  category TEXT NOT NULL CHECK (category IN ('Business', 'Web Development', 'Artificial Intelligence', 'Data Analytics', 'Other')),
  description TEXT NOT NULL CHECK (length(trim(description)) >= 5 AND length(description) <= 2000),
  skills TEXT NOT NULL DEFAULT 'Not specified' CHECK (length(skills) <= 300),
  contact_email TEXT NOT NULL DEFAULT '' CHECK (length(contact_email) <= 254),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Completed')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS project_collaborations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES fyp_projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (length(trim(message)) >= 5 AND length(message) <= 1000),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Accepted', 'Declined')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS accommodations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) >= 2 AND length(title) <= 140),
  city TEXT NOT NULL DEFAULT '' CHECK (length(city) <= 80),
  area TEXT NOT NULL CHECK (length(trim(area)) >= 2 AND length(area) <= 120),
  type TEXT NOT NULL CHECK (type IN ('Hostel', 'Shared Room', 'Apartment')),
  monthly_rent TEXT NOT NULL DEFAULT '' CHECK (length(monthly_rent) <= 80), -- Approximate PKR range (e.g. Around PKR 15,000 – 20,000 / mo)
  description TEXT NOT NULL CHECK (length(trim(description)) >= 5 AND length(description) <= 1500),
  image_url TEXT NOT NULL DEFAULT 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS accommodation_inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  accommodation_id INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
  city TEXT NOT NULL DEFAULT '' CHECK (length(city) <= 80),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (length(trim(message)) >= 5 AND length(message) <= 1000),
  move_in_date TEXT NOT NULL DEFAULT '' CHECK (length(move_in_date) <= 30),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Replied', 'Closed')),
  is_priority INTEGER NOT NULL DEFAULT 0 CHECK (is_priority IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('community', 'internship', 'project', 'accommodation')),
  item_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, item_type, item_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) <= 160),
  body TEXT NOT NULL CHECK (length(body) <= 500),
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method_type TEXT NOT NULL CHECK (method_type IN ('JazzCash', 'EasyPaisa', 'Mastercard', 'Visa Card')),
  brand TEXT NOT NULL CHECK (brand IN ('JazzCash', 'EasyPaisa', 'Mastercard', 'Visa Card') AND brand = method_type),
  holder_name TEXT NOT NULL CHECK (length(trim(holder_name)) >= 2 AND length(holder_name) <= 120),
  label TEXT NOT NULL CHECK (length(trim(label)) >= 1 AND length(label) <= 80),
  last4 TEXT NOT NULL CHECK (length(last4) = 4),
  exp_month TEXT NOT NULL DEFAULT '' CHECK (length(exp_month) <= 2),
  exp_year TEXT NOT NULL DEFAULT '' CHECK (length(exp_year) <= 4),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('premium_monthly', 'premium_yearly')),
  plan_name TEXT NOT NULL CHECK (plan_name IN ('Premium Monthly', 'Premium Yearly')),
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('monthly', 'yearly')),
  amount_pkr INTEGER NOT NULL CHECK (
    (plan_id = 'premium_monthly' AND amount_pkr = 999) OR
    (plan_id = 'premium_yearly' AND amount_pkr = 7999)
  ),
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  payment_method_id INTEGER REFERENCES payment_methods(id) ON DELETE SET NULL,
  payment_method_summary TEXT NOT NULL CHECK (length(payment_method_summary) <= 120),
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('sandbox', 'stripe')),
  reference_code TEXT NOT NULL UNIQUE CHECK (length(reference_code) >= 6 AND length(reference_code) <= 64),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Active', 'Cancelled', 'Rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id TEXT NOT NULL UNIQUE CHECK (payment_id LIKE 'HUB-PAY-%' AND length(payment_id) <= 64),
  subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  reference_code TEXT NOT NULL CHECK (reference_code LIKE 'HUB-SUB-%' AND length(reference_code) <= 64),
  receipt_number TEXT NOT NULL UNIQUE CHECK (receipt_number LIKE 'HUB-RCT-%' AND length(receipt_number) <= 64),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('premium_monthly', 'premium_yearly')),
  plan_name TEXT NOT NULL CHECK (plan_name IN ('Premium Monthly', 'Premium Yearly')),
  amount_pkr INTEGER NOT NULL CHECK (
    (plan_id = 'premium_monthly' AND amount_pkr = 999) OR
    (plan_id = 'premium_yearly' AND amount_pkr = 7999)
  ),
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  provider TEXT NOT NULL CHECK (provider IN ('JazzCash', 'EasyPaisa', 'Mastercard', 'Visa Card')),
  payment_method_id INTEGER REFERENCES payment_methods(id) ON DELETE SET NULL,
  masked_last4 TEXT NOT NULL CHECK (length(masked_last4) = 4),
  payment_method_summary TEXT NOT NULL CHECK (length(payment_method_summary) <= 120),
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('sandbox', 'stripe')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed', 'Failed', 'Refunded', 'Cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_code TEXT NOT NULL CHECK (reference_code LIKE 'HUB-VER-%' AND length(reference_code) <= 64),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL CHECK (length(user_email) <= 254),
  publisher_email TEXT NOT NULL CHECK (length(publisher_email) <= 254),
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) <= 254),
  recipient_role TEXT NOT NULL CHECK (recipient_role IN ('user', 'publisher')),
  event_type TEXT NOT NULL CHECK (event_type IN ('internship_application', 'internship_status', 'project_shared', 'project_collaboration', 'project_status', 'community_joined', 'accommodation_inquiry', 'accommodation_status')),
  stage TEXT NOT NULL CHECK (stage IN ('Received', 'Processing', 'Confirmed', 'Declined')),
  ref_type TEXT NOT NULL CHECK (ref_type IN ('application', 'collaboration', 'inquiry', 'community', 'project')),
  ref_id TEXT NOT NULL CHECK (length(ref_id) >= 1 AND length(ref_id) <= 128),
  listing_title TEXT NOT NULL DEFAULT '' CHECK (length(listing_title) <= 160),
  subject TEXT NOT NULL CHECK (length(subject) >= 3 AND length(subject) <= 200),
  body_text TEXT NOT NULL CHECK (length(body_text) >= 5 AND length(body_text) <= 4000),
  has_cv_attachment INTEGER NOT NULL DEFAULT 0 CHECK (has_cv_attachment IN (0, 1)),
  cv_file_name TEXT NOT NULL DEFAULT '' CHECK (length(cv_file_name) <= 180),
  cv_url TEXT NOT NULL DEFAULT '' CHECK (length(cv_url) <= 500),
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('Sent', 'Queued', 'Failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for filtering, joins, and lookups
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_communities_category ON communities(category);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON community_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_community ON community_memberships(community_id);
CREATE INDEX IF NOT EXISTS idx_internships_type ON internships(type);
CREATE INDEX IF NOT EXISTS idx_premium_internships_type ON premium_internships(type);
CREATE INDEX IF NOT EXISTS idx_applications_user ON internship_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_internship ON internship_applications(internship_id);
CREATE INDEX IF NOT EXISTS idx_projects_category ON fyp_projects(category);
CREATE INDEX IF NOT EXISTS idx_projects_status ON fyp_projects(status);
CREATE INDEX IF NOT EXISTS idx_collaborations_project ON project_collaborations(project_id);
CREATE INDEX IF NOT EXISTS idx_collaborations_user ON project_collaborations(user_id);
CREATE INDEX IF NOT EXISTS idx_accommodations_type ON accommodations(type);
CREATE INDEX IF NOT EXISTS idx_accommodations_city ON accommodations(city);
CREATE INDEX IF NOT EXISTS idx_inquiries_accommodation ON accommodation_inquiries(accommodation_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_user ON accommodation_inquiries(user_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_payment_methods_user ON payment_methods(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_subscription ON payments(subscription_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
CREATE INDEX IF NOT EXISTS idx_email_logs_user ON email_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_ref ON email_logs(reference_code);

