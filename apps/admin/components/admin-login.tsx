'use client';
import { LoginForm } from '@yianen/web';
import { isStaff } from '@/lib/access';

export function AdminLogin() {
  return <LoginForm product="Back-office" home="/" accept={isStaff} refusal="Ce compte n’a pas accès au back-office YIANEN." />;
}
