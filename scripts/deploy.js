// Déploie UrbanIssueRegistry et exporte adresse + ABI vers le frontend.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Déploiement avec le compte :", deployer.address);

  const registry = await (await hre.ethers.getContractFactory("UrbanIssueRegistry")).deploy();
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  const chainId = Number((await hre.ethers.provider.getNetwork()).chainId);
  console.log(`UrbanIssueRegistry déployé à : ${address} (chainId ${chainId}, réseau ${hre.network.name})`);

  const artifact = await hre.artifacts.readArtifact("UrbanIssueRegistry");
  const outDir = path.join(__dirname, "..", "frontend", "src", "contract");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "abi.json"), JSON.stringify(artifact.abi, null, 2));

  const file = path.join(outDir, "deployments.json");
  const deployments = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  deployments[chainId] = address;
  fs.writeFileSync(file, JSON.stringify(deployments, null, 2));
  console.log("ABI et adresse exportés dans frontend/src/contract/");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
