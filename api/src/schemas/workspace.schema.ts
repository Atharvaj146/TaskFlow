import { z } from 'zod';
import { Role } from '@prisma/client';

const slug = z
  .string()
  .trim()
  .min(1, 'Slug is required')
  .max(50)
  .regex(/^[a-z0-9-]+$/, 'Slug must be alphanumeric lowercase and may contain hyphens');

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required').max(100),
  slug,
});

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1, 'Workspace name cannot be empty').max(100).optional(),
    slug: slug.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  role: z.nativeEnum(Role).default(Role.MEMBER),
});

export const createInviteSchema = z.object({
  role: z.nativeEnum(Role).default(Role.MEMBER),
  expiresInDays: z.number().int().min(1).max(30).default(7),
  maxUses: z.number().int().min(1).max(500).nullable().optional(),
});

export const updateMemberSchema = z.object({
  role: z.nativeEnum(Role),
});

export const transferOwnershipSchema = z.object({
  userId: z.string().trim().min(1),
});

const labelColor = z.enum(['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink']);

export const createLabelSchema = z.object({
  name: z.string().trim().min(1).max(32),
  color: labelColor.default('gray'),
});

export const updateLabelSchema = z
  .object({ name: z.string().trim().min(1).max(32).optional(), color: labelColor.optional() })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

export const deleteWorkspaceSchema = z.object({
  confirmName: z.string().min(1),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
