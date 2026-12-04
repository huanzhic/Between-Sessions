import "dotenv/config";

async function main() {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.ALLOW_DEMO_SEED !== "true"
  ) {
    throw new Error("Demo seeding is not enabled.");
  }

  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");

  if (
    !["localhost", "127.0.0.1", "db.prisma.io"].includes(
      databaseUrl.hostname
    )
  ) {
    throw new Error("Unapproved database host.");
  }

  const demoPassword = process.env.DEMO_SEED_PASSWORD;

  if (!demoPassword || demoPassword.length < 12) {
  throw new Error("A demo password of at least 12 characters is required.");
  }

  const { prisma } = await import("../src/lib/prisma.js");

  try {
    const { auth } = await import("../src/lib/auth.js");

    const users = [
      {
        name: "Dr. Lee",
        email: "therapist@example.com",
        role: "therapist",
      },
      {
        name: "Maya",
        email: "maya@example.com",
        role: "client",
      },
      {
        name: "Alex",
        email: "alex@example.com",
        role: "client",
      },
    ];

    for (const user of users) {
      const existing = await prisma.user.findUnique({
        where: { email: user.email },
      });

      if (existing) {
        
        if (existing.role !== user.role) {
          throw new Error(`Incorrect role for ${user.email}`);
        }
        console.log(`Already exists: ${user.email}`);
       continue;
      }

      const result = await auth.api.signUpEmail({
        body: {
          name: user.name,
          email: user.email,
          password: demoPassword,
        },
      });

      await prisma.user.update({
        where: { id: result.user.id },
        data: { role: user.role },
      });

      console.log(`Created ${user.role}: ${user.email}`);
    }

    const therapist = await prisma.user.findUniqueOrThrow({
  where: { email: "therapist@example.com" },
});

const client = await prisma.user.findUniqueOrThrow({
  where: { email: "maya@example.com" },
});

    if (therapist.role !== "therapist" || client.role !== "client") {
  throw new Error("Incorrect demo account roles.");
}

const relationship = await prisma.therapistClient.upsert({
  where: {
    therapistId_clientId: {
      therapistId: therapist.id,
      clientId: client.id,
    },
  },
  update: {},
  create: {
    therapistId: therapist.id,
    clientId: client.id,
    status: "active",
  },
});

if (relationship.status !== "active") {
  throw new Error("Demo relationship is inactive.");
}

const appointment = await prisma.appointment.upsert({
  where: {
    id: "10000000-0000-4000-8000-000000000001",
  },
  update: {},
  create: {
    id: "10000000-0000-4000-8000-000000000001",
    therapistClientId: relationship.id,
    startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    timeZone: "America/Los_Angeles",
    status: "scheduled",
  },
});

if (appointment.therapistClientId !== relationship.id) {
  throw new Error("Demo appointment belongs to another relationship.");
}

console.log("Demo appointment:", appointment.id);
console.log("Appointment date:", appointment.startsAt);

const activity = await prisma.activity.upsert({
  where: {
    id: "10000000-0000-4000-8000-000000000002",
  },
  update: {},
  create: {
    id: "10000000-0000-4000-8000-000000000002",
    therapistClientId: relationship.id,
    appointmentId: appointment.id,
    topic: "Reflecting on a stressful moment",
  },
});

if (
  activity.therapistClientId !== relationship.id ||
  activity.appointmentId !== appointment.id
) {
  throw new Error("Demo activity has incorrect ownership.");
}

console.log("Demo activity:", activity.id);

const questions = [
  "Describe a stressful moment you experienced this week.",
  "What thoughts went through your mind?",
  "How did you feel during that moment?",
  "How did you respond to the situation?",
];

for (const [index, prompt] of questions.entries()) {
  await prisma.activityQuestion.upsert({
    where: {
      activityId_position: {
        activityId: activity.id,
        position: index + 1,
      },
    },
    update: {},
    create: {
      activityId: activity.id,
      prompt,
      position: index + 1,
    },
  });
}

console.log("Demo reflection questions created.");

console.log("Therapist-client relationship:", relationship.id);
    console.log("Demo accounts seeded successfully.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Seeding failed:", error);
  process.exitCode = 1;
});