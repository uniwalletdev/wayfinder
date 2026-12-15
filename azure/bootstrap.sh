#!/usr/bin/env bash
# One-time Azure setup for the Uni portfolio. In Azure Cloud Shell (Bash), paste:
#
#   bash <(curl -sL https://raw.githubusercontent.com/uniwalletdev/wayfinder/azure-prep/azure/bootstrap.sh)
#
# No GitHub sign-in needed. Safe to run again: anything that exists is reused.
#
# Creates, in UK South, resource group rg-uni (delete it to undo everything):
#   container registry, Container Apps environment, PostgreSQL 17 (one database
#   per app), a Key Vault holding the database URLs, and a passwordless sign-in
#   for the GitHub workflows. Prints a short AZURE CONFIG block at the end:
#   send a screenshot of it to Claude, which commits it to the repos.

set -euo pipefail

LOCATION="${LOCATION:-uksouth}"
RG="${RG:-rg-uni}"
ENV_NAME="${ENV_NAME:-uni-env}"
GH_OWNER="${GH_OWNER:-uniwalletdev}"
# GitHub repo (exact case — GitHub's sign-in token is case-sensitive) → its
# Postgres database name, or "-" for a static site with no database.
# Apostolic_faith_communication is deliberately absent: it deploys to the
# church's own Azure subscription (see that repo's docs/DEPLOY-AZURE.md).
declare -A DB_FOR=(
  [barber]=barber
  [wayfinder]=wayfinder
  [unisocial_communication]=unisocial
  [unidriver]=unidriver
  [PORNBLOCK]=pornblock
  [unitrader]=unitrader
  [uniwallet]=-
  [unihire.ai]=-
)
REPOS="${REPOS:-${!DB_FOR[*]}}"

SUB_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)
SUFFIX=$(echo -n "$SUB_ID" | sha1sum | cut -c1-6)
ACR="${ACR:-unireg${SUFFIX}}"
KV="${KV:-unikv${SUFFIX}}"
PG="${PG:-uni-pg-${SUFFIX}}"

echo "Subscription: $(az account show --query name -o tsv) ($SUB_ID)"
echo "Region: $LOCATION   Resource group: $RG"

for ns in Microsoft.ManagedIdentity Microsoft.KeyVault Microsoft.App Microsoft.ContainerRegistry Microsoft.DBforPostgreSQL Microsoft.OperationalInsights; do
  az provider register -n "$ns" --wait >/dev/null
done
az extension add -n containerapp --upgrade -y >/dev/null 2>&1 || true

echo "▶ Resource group"
az group create -n "$RG" -l "$LOCATION" -o none

echo "▶ Container registry ($ACR)"
az acr show -n "$ACR" -g "$RG" -o none 2>/dev/null \
  || az acr create -n "$ACR" -g "$RG" --sku Basic --admin-enabled true -o none

echo "▶ Container Apps environment ($ENV_NAME)"
az containerapp env show -n "$ENV_NAME" -g "$RG" -o none 2>/dev/null \
  || az containerapp env create -n "$ENV_NAME" -g "$RG" -l "$LOCATION" -o none

echo "▶ PostgreSQL ($PG) — takes ~5 minutes the first time"
PG_PASSWORD_FILE="$HOME/.uni-pg-password"
if ! az postgres flexible-server show -n "$PG" -g "$RG" -o none 2>/dev/null; then
  PG_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=')Aa1"
  echo "$PG_PASSWORD" > "$PG_PASSWORD_FILE"; chmod 600 "$PG_PASSWORD_FILE"
  az postgres flexible-server create -n "$PG" -g "$RG" -l "$LOCATION" \
    --tier Burstable --sku-name Standard_B1ms --storage-size 32 --version 17 \
    --admin-user uniadmin --admin-password "$PG_PASSWORD" \
    --public-access 0.0.0.0 --yes -o none
fi
PG_PASSWORD="$(cat "$PG_PASSWORD_FILE" 2>/dev/null || true)"
# Extensions the apps create (pg_trgm, pgcrypto) must be allow-listed on Azure.
az postgres flexible-server parameter set --server-name "$PG" -g "$RG" -n azure.extensions \
  --value "PG_TRGM,PGCRYPTO,UUID-OSSP,CITEXT" -o none
for repo in $REPOS; do
  db="${DB_FOR[$repo]:--}"; [ "$db" = "-" ] && continue
  az postgres flexible-server db show --server-name "$PG" -g "$RG" --name "$db" -o none 2>/dev/null \
    || az postgres flexible-server db create --server-name "$PG" -g "$RG" --name "$db" -o none
done

echo "▶ GitHub deploy identity (managed identity + OIDC, no stored secret)"
# A user-assigned managed identity, not an app registration: it needs no
# Microsoft Graph token, which Cloud Shell on a phone often fails to get.
az identity show -n github-uni-deploy -g "$RG" -o none 2>/dev/null \
  || az identity create -n github-uni-deploy -g "$RG" -l "$LOCATION" -o none
APP_ID=$(az identity show -n github-uni-deploy -g "$RG" --query clientId -o tsv)
SP_OBJ=$(az identity show -n github-uni-deploy -g "$RG" --query principalId -o tsv)
az role assignment create --assignee-object-id "$SP_OBJ" --assignee-principal-type ServicePrincipal \
  --role Contributor --scope "/subscriptions/$SUB_ID/resourceGroups/$RG" -o none 2>/dev/null || true
for repo in $REPOS; do
  name="gh-$(echo "$repo" | tr -c 'a-zA-Z0-9-\n' '-')"
  az identity federated-credential show -n "$name" --identity-name github-uni-deploy -g "$RG" -o none 2>/dev/null \
    || az identity federated-credential create -n "$name" --identity-name github-uni-deploy -g "$RG" \
         --issuer https://token.actions.githubusercontent.com \
         --subject "repo:$GH_OWNER/$repo:environment:azure" \
         --audiences api://AzureADTokenExchange -o none
done
# Some repos present a newer subject that includes numeric IDs
# (repo:owner@ownerId/name@repoId:...), so trust that form too.
GH_OWNER_ID="${GH_OWNER_ID:-214054299}"
declare -A REPO_ID=([barber]=1350700192 [wayfinder]=1250201695 [unisocial_communication]=1487650485
  [unidriver]=1297043772 [PORNBLOCK]=1191260042 [unitrader]=1168279585 [uniwallet]=992977230 [unihire.ai]=1140541246)
for repo in $REPOS; do
  rid="${REPO_ID[$repo]:-}"; [ -n "$rid" ] || continue
  name="ghid-$(echo "$repo" | tr -c 'a-zA-Z0-9-\n' '-')"
  az identity federated-credential show -n "$name" --identity-name github-uni-deploy -g "$RG" -o none 2>/dev/null \
    || az identity federated-credential create -n "$name" --identity-name github-uni-deploy -g "$RG" \
         --issuer https://token.actions.githubusercontent.com \
         --subject "repo:$GH_OWNER@$GH_OWNER_ID/$repo@$rid:environment:azure" \
         --audiences api://AzureADTokenExchange -o none
done

PG_HOST="$PG.postgres.database.azure.com"

echo "▶ Key Vault ($KV) with each app's database URL"
az keyvault show -n "$KV" -g "$RG" -o none 2>/dev/null \
  || az keyvault create -n "$KV" -g "$RG" -l "$LOCATION" --enable-rbac-authorization false -o none
# Your own object ID, read from your Azure sign-in token (no Graph call needed).
ME=$(az account get-access-token --query accessToken -o tsv | python3 -c "
import sys, json, base64
p = sys.stdin.read().strip().split('.')[1]; p += '=' * (-len(p) % 4)
print(json.loads(base64.urlsafe_b64decode(p))['oid'])")
az keyvault set-policy -n "$KV" --object-id "$ME" --secret-permissions get list set delete -o none
az keyvault set-policy -n "$KV" --object-id "$SP_OBJ" --secret-permissions get list -o none
if [ -z "$PG_PASSWORD" ]; then
  # Password not kept in this (ephemeral) Cloud Shell: set a new one.
  PG_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=')Aa1"
  az postgres flexible-server update -n "$PG" -g "$RG" --admin-password "$PG_PASSWORD" -o none
fi
for repo in $REPOS; do
  db="${DB_FOR[$repo]:--}"; [ "$db" = "-" ] && continue
  az keyvault secret set --vault-name "$KV" -n "db-url-$db" \
    --value "postgresql://uniadmin:$PG_PASSWORD@$PG_HOST:5432/$db?sslmode=require" -o none
done

echo
echo "════════ AZURE CONFIG — screenshot this and send it to Claude ════════"
echo "AZURE_CLIENT_ID=$APP_ID"
echo "AZURE_TENANT_ID=$TENANT_ID"
echo "AZURE_SUBSCRIPTION_ID=$SUB_ID"
echo "AZURE_RG=$RG"
echo "AZURE_ACR=$ACR"
echo "AZURE_ENV=$ENV_NAME"
echo "AZURE_KV=$KV"
echo "AZURE_PG=$PG"
echo "══════════════════════════════════════════════════════════════════════"
echo "(No passwords above. Database passwords are in Key Vault $KV.)"
