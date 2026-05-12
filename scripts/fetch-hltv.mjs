import { fetchHltvText, HLTV_SOURCE } from "../src/hltv-source.mjs";

function parseArgs(argv) {
  const args = {
    path: "home",
    limit: 2000,
    showSource: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];

    if (value === "--show-source") {
      args.showSource = true;
      continue;
    }

    if (value === "--limit") {
      args.limit = Number.parseInt(argv[index + 1], 10);
      index += 1;
      continue;
    }

    args.path = value;
  }

  return args;
}

const args = parseArgs(process.argv.slice(2));

try {
  if (args.showSource) {
    console.log(JSON.stringify(HLTV_SOURCE, null, 2));
  } else {
    const text = await fetchHltvText(args.path);
    console.log(text.slice(0, args.limit));
  }
} catch (error) {
  console.error(error.message);
  console.error("Direct HTTP access may be blocked by HLTV. Use the Chrome-backed workflow for live extraction.");
  process.exitCode = 1;
}
