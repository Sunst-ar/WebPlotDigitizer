/*
    WebPlotDigitizer - web based chart data extraction software (and more)
    
    Copyright (C) 2025 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

wpd.serverProjects = (function() {
    const API_BASE = "/projects";
    let cachedProjects = [];
    let currentProjectId = null;

    function _loadInput() {
        return document.getElementById('server-project-id-load');
    }

    function _saveInput() {
        return document.getElementById('server-project-id-save');
    }

    function _datalist() {
        return document.getElementById('server-project-id-options');
    }

    function _updateInputs() {
        const loadInput = _loadInput();
        if (loadInput && (loadInput !== document.activeElement || loadInput.value === "")) {
            loadInput.value = currentProjectId || "";
        }
        const saveInput = _saveInput();
        if (saveInput && (saveInput !== document.activeElement || saveInput.value === "")) {
            saveInput.value = currentProjectId || "";
        }
    }

    function setCurrentProjectId(projectId) {
        currentProjectId = projectId || null;
        _updateInputs();
    }

    function _populateDatalist() {
        const list = _datalist();
        if (!list) {
            return;
        }
        list.innerHTML = "";
        cachedProjects.forEach((project) => {
            const option = document.createElement("option");
            option.value = project.id;
            const sizeInKb = project.size != null ? Math.round(project.size / 1024) : null;
            option.textContent = sizeInKb != null ?
                `${project.id} (${sizeInKb} KB)` : project.id;
            list.appendChild(option);
        });
    }

    function refreshProjectList() {
        return fetch(API_BASE).then((response) => {
            if (!response.ok) {
                throw new Error("Failed to fetch project list");
            }
            return response.json();
        }).then((payload) => {
            cachedProjects = payload.projects || [];
            _populateDatalist();
            return cachedProjects;
        }).catch((err) => {
            console.error(err);
            wpd.messagePopup.show(wpd.gettext("invalid-project"),
                err.message || "Failed to fetch project list.");
        });
    }

    function syncInputs() {
        _updateInputs();
        if (cachedProjects.length === 0) {
            refreshProjectList();
        } else {
            _populateDatalist();
        }
    }

    function _readFromBlob(projectId, blob) {
        const file = new File([blob], `${projectId}.tar`, { type: "application/x-tar" });
        return wpd.saveResume.readProjectFile(file, { projectIdOverride: projectId }).then(() => {
            setCurrentProjectId(projectId);
        });
    }

    function _fetchFromServer(projectId) {
        wpd.busyNote.show();
        return fetch(`${API_BASE}/${encodeURIComponent(projectId)}`).then((response) => {
            if (!response.ok) {
                throw new Error("Project not found on server.");
            }
            return response.blob();
        }).then((blob) => _readFromBlob(projectId, blob)).finally(() => {
            wpd.busyNote.close();
        });
    }

    function loadFromServer() {
        const input = _loadInput();
        const projectId = input ? input.value.trim() : "";
        if (!projectId) {
            wpd.messagePopup.show("Server Project",
                "Please enter a server project ID.");
            return;
        }
        wpd.popup.close('import-json-window');
        _fetchFromServer(projectId).catch((err) => {
            console.error(err);
            wpd.messagePopup.show("Server Project",
                err.message || "Failed to load project from server.");
        });
    }

    function loadProjectById(projectId) {
        if (!projectId) {
            return Promise.reject(new Error("Project ID is required."));
        }
        return _fetchFromServer(projectId).catch((err) => {
            console.error(err);
            wpd.messagePopup.show("Server Project",
                err.message || "Failed to load project from server.");
            throw err;
        });
    }

    function saveToServer() {
        const saveIdInput = _saveInput();
        let projectId = saveIdInput ? saveIdInput.value.trim() : "";
        if (!projectId && currentProjectId) {
            projectId = currentProjectId;
            _updateInputs();
        }
        if (!projectId) {
            const projectNameInput = document.getElementById('project-name-input');
            if (projectNameInput) {
                projectId = projectNameInput.value.trim();
            }
        }
        if (!projectId) {
            wpd.messagePopup.show("Server Project",
                "Please enter a server project ID.");
            return;
        }
        wpd.busyNote.show();
        wpd.saveResume.buildProjectTarBlob(projectId, projectId).then((blob) => {
            return fetch(`${API_BASE}/${encodeURIComponent(projectId)}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-tar"
                },
                body: blob
            });
        }).then((response) => {
            if (!response.ok) {
                return response.text().then(text => {
                    throw new Error(text || "Failed to save project.");
                });
            }
            setCurrentProjectId(projectId);
            refreshProjectList();
            wpd.popup.close('export-json-window');
            wpd.messagePopup.show("Server Project",
                "Project saved on server.");
        }).catch((err) => {
            console.error(err);
            wpd.messagePopup.show("Server Project",
                err.message || "Failed to save project to server.");
        }).finally(() => {
            wpd.busyNote.close();
        });
    }

    return {
        syncInputs,
        refreshProjectList,
        loadFromServer,
        saveToServer,
        setCurrentProjectId,
        loadProjectById,
        getCurrentProjectId: () => currentProjectId
    };
})();
