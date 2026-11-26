// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title UrbanIssueRegistry
/// @notice Registre de signalements urbains (Smart City) avec historique traçable.
/// @dev Cycle de vie : Reported → Assigned → InProgress → Resolved → Closed.
///      Tout citoyen peut signaler ; seuls l'owner et les agents municipaux gèrent le suivi.
///      Ne stocker AUCUNE donnée personnelle : `reportedBy` est un pseudonyme (ex. "Citizen01").
contract UrbanIssueRegistry {
    enum Status { Reported, Assigned, InProgress, Resolved, Closed }
    enum Priority { Low, Medium, High, Critical }
    enum Action { Created, Assigned, StatusChanged }

    struct Issue {
        uint256 id;
        string issueCode;      // référence métier, ex. CITY-2026-001 (unique)
        string issueType;      // ex. StreetLight
        string location;
        string description;
        string reportDate;     // AAAA-MM-JJ
        Priority priority;
        string reportedBy;     // pseudonyme, jamais de données personnelles
        string assignedTo;     // équipe d'intervention ("" = non affecté)
        Status status;
        address reporter;      // adresse blockchain de l'auteur du signalement
        uint64 createdAt;
        uint64 updatedAt;
    }

    /// Données d'entrée pour créer un signalement (une struct évite « stack too deep »).
    struct IssueInput {
        string issueCode;
        string issueType;
        string location;
        string description;
        string reportDate;
        Priority priority;
        string reportedBy;
        string assignedTo;     // optionnel, réservé aux agents
    }

    struct HistoryEntry {
        uint64 timestamp;
        address actor;         // adresse blockchain de l'acteur
        Action action;
        Status status;         // statut après l'action
        string team;           // équipe concernée (si pertinent)
        string comment;
    }

    address public owner;
    mapping(address => bool) public agents;

    uint256 public totalIssues; // les identifiants commencent à 1
    mapping(uint256 => Issue) private _issues;
    mapping(uint256 => HistoryEntry[]) private _history;
    mapping(bytes32 => uint256) private _idByCode; // keccak256(issueCode) => id (0 = inexistant)

    uint256 public constant MAX_BATCH_SIZE = 30;
    uint256 public constant MAX_FIELD_BYTES = 300;

    event IssueCreated(uint256 indexed id, string issueCode, string issueType, Priority priority, address indexed reporter);
    event IssueAssigned(uint256 indexed id, string team, string comment, address indexed by);
    event StatusUpdated(uint256 indexed id, Status oldStatus, Status newStatus, string comment, address indexed by);
    event AgentUpdated(address indexed account, bool isAgent);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotAgent();
    error EmptyField(string field);
    error FieldTooLong(string field);
    error DuplicateIssueCode(string issueCode);
    error BatchTooLarge(uint256 size, uint256 max);
    error EmptyBatch();
    error IssueNotFound(uint256 id);
    error InvalidTransition(Status from, Status to);
    error IssueClosed(uint256 id);
    error ZeroAddress();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyAgent() {
        if (!_isAgent(msg.sender)) revert NotAgent();
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // ───────────────────────── Administration ─────────────────────────

    function setAgent(address account, bool enabled) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        agents[account] = enabled;
        emit AgentUpdated(account, enabled);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function isAgent(address account) external view returns (bool) {
        return _isAgent(account);
    }

    function _isAgent(address account) internal view returns (bool) {
        return account == owner || agents[account];
    }

    // ─────────────────────────── Création ─────────────────────────────

    /// @notice Déclare un signalement. Ouvert à tous les citoyens.
    ///         Seul un agent peut renseigner `assignedTo` à la création.
    function createIssue(IssueInput calldata input) external returns (uint256 id) {
        id = _create(input);
    }

    /// @notice Création en lot (import Excel) — réservée aux agents municipaux.
    function batchCreateIssues(IssueInput[] calldata inputs) external onlyAgent {
        uint256 n = inputs.length;
        if (n == 0) revert EmptyBatch();
        if (n > MAX_BATCH_SIZE) revert BatchTooLarge(n, MAX_BATCH_SIZE);
        for (uint256 i = 0; i < n; i++) {
            _create(inputs[i]);
        }
    }

    function _create(IssueInput calldata input) internal returns (uint256 id) {
        _requireField(input.issueCode, "issueCode");
        _requireField(input.issueType, "issueType");
        _requireField(input.location, "location");
        _requireField(input.description, "description");
        _requireField(input.reportDate, "reportDate");
        _requireMaxLen(input.reportedBy, "reportedBy");
        _requireMaxLen(input.assignedTo, "assignedTo");

        bytes32 key = keccak256(bytes(input.issueCode));
        if (_idByCode[key] != 0) revert DuplicateIssueCode(input.issueCode);

        bool withTeam = bytes(input.assignedTo).length != 0;
        if (withTeam && !_isAgent(msg.sender)) revert NotAgent();

        id = ++totalIssues;
        _idByCode[key] = id;

        Issue storage s = _issues[id];
        s.id = id;
        s.issueCode = input.issueCode;
        s.issueType = input.issueType;
        s.location = input.location;
        s.description = input.description;
        s.reportDate = input.reportDate;
        s.priority = input.priority;
        s.reportedBy = input.reportedBy;
        s.status = Status.Reported;
        s.reporter = msg.sender;
        s.createdAt = uint64(block.timestamp);
        s.updatedAt = uint64(block.timestamp);

        _history[id].push(
            HistoryEntry(uint64(block.timestamp), msg.sender, Action.Created, Status.Reported, "", unicode"Signalement créé")
        );
        emit IssueCreated(id, input.issueCode, input.issueType, input.priority, msg.sender);

        if (withTeam) _assign(id, input.assignedTo, unicode"Affectation à la création");
    }

    // ───────────────────────────── Suivi ──────────────────────────────

    /// @notice Affecte (ou réaffecte) une équipe. Possible tant que le signalement est Reported ou Assigned.
    function assignIssue(uint256 id, string calldata team, string calldata comment) external onlyAgent {
        _requireExists(id);
        _requireField(team, "team");
        _requireMaxLen(comment, "comment");
        Status current = _issues[id].status;
        if (current != Status.Reported && current != Status.Assigned) revert InvalidTransition(current, Status.Assigned);
        _assign(id, team, comment);
    }

    function _assign(uint256 id, string memory team, string memory comment) internal {
        Issue storage s = _issues[id];
        Status old = s.status;
        s.assignedTo = team;
        s.status = Status.Assigned;
        s.updatedAt = uint64(block.timestamp);
        _history[id].push(HistoryEntry(uint64(block.timestamp), msg.sender, Action.Assigned, Status.Assigned, team, comment));
        emit IssueAssigned(id, team, comment, msg.sender);
        emit StatusUpdated(id, old, Status.Assigned, comment, msg.sender);
    }

    /// @notice Fait avancer le statut d'une étape : Assigned → InProgress → Resolved → Closed.
    ///         (Reported → Assigned passe obligatoirement par assignIssue.)
    function updateStatus(uint256 id, Status newStatus, string calldata comment) external onlyAgent {
        _requireExists(id);
        _requireMaxLen(comment, "comment");
        Issue storage s = _issues[id];
        Status old = s.status;
        if (old == Status.Closed) revert IssueClosed(id);
        if (newStatus == Status.Assigned || uint8(newStatus) != uint8(old) + 1) revert InvalidTransition(old, newStatus);

        s.status = newStatus;
        s.updatedAt = uint64(block.timestamp);
        _history[id].push(
            HistoryEntry(uint64(block.timestamp), msg.sender, Action.StatusChanged, newStatus, s.assignedTo, comment)
        );
        emit StatusUpdated(id, old, newStatus, comment, msg.sender);
    }

    // ───────────────────────────── Lecture ────────────────────────────

    function getIssue(uint256 id) external view returns (Issue memory) {
        _requireExists(id);
        return _issues[id];
    }

    /// @notice Liste paginée : `count` signalements à partir de l'identifiant `startId`.
    function getIssues(uint256 startId, uint256 count) external view returns (Issue[] memory list) {
        if (startId == 0 || startId > totalIssues || count == 0) return new Issue[](0);
        uint256 end = startId + count - 1;
        if (end > totalIssues) end = totalIssues;
        list = new Issue[](end - startId + 1);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = _issues[startId + i];
        }
    }

    function getHistory(uint256 id) external view returns (HistoryEntry[] memory) {
        _requireExists(id);
        return _history[id];
    }

    /// @return id 0 si aucun signalement n'a ce code.
    function findByCode(string calldata issueCode) external view returns (uint256 id) {
        return _idByCode[keccak256(bytes(issueCode))];
    }

    // ───────────────────────────── Utilitaires ────────────────────────

    function _requireExists(uint256 id) internal view {
        if (id == 0 || id > totalIssues) revert IssueNotFound(id);
    }

    function _requireField(string memory v, string memory name) internal pure {
        if (bytes(v).length == 0) revert EmptyField(name);
        if (bytes(v).length > MAX_FIELD_BYTES) revert FieldTooLong(name);
    }

    function _requireMaxLen(string memory v, string memory name) internal pure {
        if (bytes(v).length > MAX_FIELD_BYTES) revert FieldTooLong(name);
    }
}
