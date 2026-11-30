# ============================================================================
# Workload identity for the chess-tactics app pod's Postgres access
# ============================================================================
# The app authenticates to Azure Database for PostgreSQL passwordless: the pod
# projects its ServiceAccount token, exchanges it (via this federated credential)
# for an Entra ID token, and presents that token as the Postgres password. The
# same UAMI is made the server's Entra administrator in postgres.tf, so the
# schema migrations the app runs at startup execute under this identity.
#
# Mirrors the glimmung/tank-operator pattern. The UAMI receives no
# subscription-level role: database authority is scoped to Postgres, while
# media permissions are declared separately and narrowly in storage.tf.

resource "azurerm_user_assigned_identity" "app" {
  name                = "chess-tactics-identity"
  resource_group_name = azurerm_resource_group.chess_tactics.name
  location            = azurerm_resource_group.chess_tactics.location
}

# Federated credential: trust SA tokens the AKS OIDC issuer signs for the
# chess-tactics app ServiceAccount. The azure-workload-identity webhook projects
# the token into the pod; DefaultAzureCredential exchanges it for this UAMI's
# Entra token at connect time (see backend/db).
resource "azurerm_federated_identity_credential" "app" {
  name                = "aks-chess-tactics"
  resource_group_name = azurerm_resource_group.chess_tactics.name
  parent_id           = azurerm_user_assigned_identity.app.id
  audience            = ["api://AzureADTokenExchange"]
  issuer              = local.aks_oidc_issuer_url
  subject             = "system:serviceaccount:chess-tactics:chess-tactics"
}

# ============================================================================
# Workload identity for the BGM metadata sync
# ============================================================================
# The chart's bgm-sync CronJob runs as its own ServiceAccount and UAMI, so the
# app identity stays BGM read-only (storage.tf). This one gets only the BGM
# container's blob read/write/add role (bgm_metadata_writer), no delete.

resource "azurerm_user_assigned_identity" "bgm_sync" {
  name                = "chess-tactics-bgm-sync"
  resource_group_name = azurerm_resource_group.chess_tactics.name
  location            = azurerm_resource_group.chess_tactics.location
}

resource "azurerm_federated_identity_credential" "bgm_sync" {
  name                = "aks-chess-tactics-bgm-sync"
  resource_group_name = azurerm_resource_group.chess_tactics.name
  parent_id           = azurerm_user_assigned_identity.bgm_sync.id
  audience            = ["api://AzureADTokenExchange"]
  issuer              = local.aks_oidc_issuer_url
  subject             = "system:serviceaccount:chess-tactics:chess-tactics-bgm-sync"
}
