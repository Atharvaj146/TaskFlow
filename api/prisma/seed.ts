/**
 * Local development seed:  pnpm --filter api db:seed
 * Creates demo@taskflow.dev / taskflow123 with a fully populated workspace.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { seedDemoWorkspace } from '../src/services/demo.service';

const prisma = new PrismaClient();

async function main() {
  const email = 'demo@taskflow.dev';
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Seed user ${email} already exists — nothing to do.`);
    return;
  }

  const user = await prisma.user.create({
    data: { email, name: 'Alex Morgan', password: await bcrypt.hash('taskflow123', 12) },
  });
  await seedDemoWorkspace({ ownerId: user.id, ownerName: user.name, suffix: 'local', isDemo: false });
  console.log(`Seeded workspace for ${email} (password: taskflow123)`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
