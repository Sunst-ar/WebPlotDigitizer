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

wpd.saveResume = (function() {

    let gcloudProject = null;

    function save() {
        wpd.popup.show('export-json-window');
        if (wpd.serverProjects && typeof wpd.serverProjects.syncInputs === "function") {
            wpd.serverProjects.syncInputs();
        }
    }

    function load() {
        wpd.popup.show('import-json-window');
        if (wpd.serverProjects && typeof wpd.serverProjects.syncInputs === "function") {
            wpd.serverProjects.syncInputs();
        }
    }

    function resumeFromJSON(json_data) {
        const plotData = wpd.appData.getPlotData();
        const metadata = plotData.deserialize(json_data);
        _loadMetadata(metadata);
        wpd.tree.refresh();
    }

    function generateJSON() {
        const plotData = wpd.appData.getPlotData();
        const metadata = wpd.appData.getFileManager().getMetadata();
        let jsonObj = plotData.serialize(metadata);

        // 构建dataset对象
        if (Array.isArray(jsonObj.datasetColl)) {
            let dataset = {};
            jsonObj.datasetColl.forEach(ds => {
                if (ds && ds.name && Array.isArray(ds.data)) {
                    // 复制data并去除每个点的value属性
                    let dataWithoutValue = ds.data.map(pt => {
                        let { value, ...rest } = pt;
                        return rest;
                    });
                    dataset[ds.name] = dataWithoutValue;
                }
            });
            jsonObj.dataset = dataset;
        }

        return JSON.stringify(jsonObj);
    }


    // function generateJSON() {
    //     const plotData = wpd.appData.getPlotData();
    //     const metadata = wpd.appData.getFileManager().getMetadata();
    //     return JSON.stringify(plotData.serialize(metadata));
    // }

    function _loadMetadata(metadata) {
        let data = {};
        if (metadata && Object.keys(metadata).length !== 0) {
            data = metadata;
        }
        wpd.appData.getFileManager().loadMetadata(data);
    }

    function stripIllegalCharacters(filename) {
        return filename.replace(/[^a-zA-Z\d+\.\-_\s]/g, "_");
    }

    function downloadJSON() {
        // get project name
        let projectName =
            stripIllegalCharacters(document.getElementById("project-name-input").value) + ".json";

        wpd.download.json(generateJSON(), projectName);
        wpd.popup.close('export-json-window');
    }

    function _createTarWriter(projectName, json, imageFiles, imageFileNames, options = {}) {
        const projectInfoObj = {
            version: [4, 0],
            json: 'wpd.json',
            images: imageFileNames
        };
        if (options.serverProjectId) {
            projectInfoObj.serverProjectId = options.serverProjectId;
        }
        const projectInfo = JSON.stringify(projectInfoObj);
        const tarWriter = new tarball.TarWriter();
        tarWriter.addFolder(projectName + '/');
        tarWriter.addTextFile(projectName + '/info.json', projectInfo);
        tarWriter.addTextFile(projectName + '/wpd.json', json);
        for (let i = 0; i < imageFiles.length; i++) {
            tarWriter.addFile(projectName + '/' + imageFileNames[i], imageFiles[i]);
        }
        return tarWriter;
    }

    function buildProjectTarBlob(projectName, serverProjectId) {
        const safeName = stripIllegalCharacters(projectName || "wpd_project");
        const json = generateJSON();
        return wpd.graphicsWidget.getImageFiles().then(imageFiles => {
            const imageFileNames = imageFiles.map(file => file.name);
            const tarWriter = _createTarWriter(safeName, json, imageFiles, imageFileNames, {
                serverProjectId: serverProjectId || null
            });
            return tarWriter.writeBlob();
        });
    }

    function downloadProject() {
        // get project name
        const projectName =
            stripIllegalCharacters(document.getElementById('project-name-input').value);

        const serverProjectId = (wpd.serverProjects &&
            typeof wpd.serverProjects.getCurrentProjectId === "function")
            ? wpd.serverProjects.getCurrentProjectId()
            : null;
        wpd.busyNote.show();
        buildProjectTarBlob(projectName, serverProjectId).then((blob) => {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = projectName + ".tar";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }).catch((err) => {
            console.error(err);
            wpd.messagePopup.show(wpd.gettext("invalid-project"),
                wpd.gettext("invalid-project-msg"));
        }).finally(() => {
            wpd.busyNote.close();
            wpd.popup.close('export-json-window');
        });
    }

    function readJSONFileOnly(jsonFile) {
        var fileReader = new FileReader();
        fileReader.onload = function() {
            var json_data = JSON.parse(fileReader.result);
            resumeFromJSON(json_data);

            wpd.graphicsWidget.resetData();
            wpd.graphicsWidget.removeTool();
            wpd.graphicsWidget.removeRepainter();
            wpd.tree.refresh();
            wpd.messagePopup.show(wpd.gettext('import-json'), wpd.gettext("json-data-loaded"));
            afterProjectLoaded();
        };
        fileReader.readAsText(jsonFile);
    }

    function readProjectFile(file, options = {}) {
        wpd.busyNote.show();
        var tarReader = new tarball.TarReader();
        return tarReader.readFile(file).then(
            function(fileInfo) {
                wpd.busyNote.close();
                const infoIndex = fileInfo.findIndex(info => info.name.endsWith('/info.json'));
                if (infoIndex >= 0) {
                    const projectName = fileInfo[infoIndex].name.replace('/info.json', '');
                    let storedProjectId = null;
                    try {
                        const infoMetadata = JSON.parse(tarReader.getTextFile(projectName + '/info.json'));
                        if (infoMetadata && typeof infoMetadata.serverProjectId === "string") {
                            const trimmedId = infoMetadata.serverProjectId.trim();
                            if (trimmedId.length > 0) {
                                storedProjectId = trimmedId;
                            }
                        }
                    } catch (err) {
                        console.warn("Unable to parse project info metadata:", err);
                    }
                    let overrideProjectId = null;
                    if (options && typeof options.projectIdOverride === "string") {
                        overrideProjectId = options.projectIdOverride.trim();
                        if (overrideProjectId === "") {
                            overrideProjectId = null;
                        }
                    }

                    let wpdimages = [];
                    fileInfo.filter((info) => {
                        return info.type === 'file' && !info.name.endsWith('.json');
                    }).forEach((info) => {
                        let mimeType = '';
                        if (info.name.endsWith('.pdf')) {
                            mimeType = 'application/pdf';
                        } else {
                            mimeType = 'image/png';
                        }
                        const nameRegexp = new RegExp(projectName + '/', 'i');
                        const wpdimage = tarReader.getFileBlob(info.name, mimeType);
                        wpdimage.name = info.name.replace(nameRegexp, '');
                        wpdimages.push(wpdimage);
                    });

                    let wpdjson = JSON.parse(tarReader.getTextFile(projectName + '/wpd.json'));

                    wpd.imageManager.initializeFileManager(wpdimages);
                    wpd.imageManager.loadFromFile(wpdimages[0], true).then(() => {
                        const projectNameInput = document.getElementById('project-name-input');
                        const effectiveProjectId = overrideProjectId || storedProjectId || projectName;
                        if (projectNameInput) {
                            projectNameInput.value = effectiveProjectId;
                        }
                        if (wpd.serverProjects && typeof wpd.serverProjects.setCurrentProjectId === "function") {
                            wpd.serverProjects.setCurrentProjectId(effectiveProjectId);
                        }
                        resumeFromJSON(wpdjson);
                        wpd.tree.refresh();
                            wpd.messagePopup.show(wpd.gettext('import-json'),
                                wpd.gettext('json-data-loaded'));
                            afterProjectLoaded();
                        });
                }
            },
            function(err) {
                console.log(err);
                wpd.busyNote.close();
            });
    }

    function afterProjectLoaded() {
        const plotData = wpd.appData.getPlotData();
        // if we have a bunch of datasets, then select the dataset group
        if (plotData.getDatasetCount() > 0) {
            wpd.tree.selectPath("/" + wpd.gettext("datasets"));
        }
    }

    function read() {
        const $fileInput = document.getElementById('import-json-file');
        wpd.popup.close('import-json-window');
        if ($fileInput.files.length === 1) {
            let file = $fileInput.files[0];
            let fileType = file.type;
            if (fileType == "" || fileType == null) {
                // Chrome on Windows
                if (file.name.endsWith(".json")) {
                    fileType = "application/json";
                } else if (file.name.endsWith(".tar")) {
                    fileType = "application/x-tar";
                }
            }
            if (fileType == "application/json") {
                readJSONFileOnly(file);
            } else if (fileType == "application/x-tar") {
                readProjectFile(file);
            } else {
                wpd.messagePopup.show(wpd.gettext("invalid-project"),
                    wpd.gettext("invalid-project-msg"));
            }
        }
    }

    function loadCloudProject(projectId) {
        if (wpd.serverProjects && typeof wpd.serverProjects.loadProjectById === "function") {
            wpd.serverProjects.setCurrentProjectId(projectId);
            wpd.serverProjects.loadProjectById(projectId);
            return;
        }
        let cloudProject = new wpd.CloudProject(projectId);
        cloudProject.download().then(
            (projectFiles) => {
                let wpdimages = cloudProject.getAllProjectImages();
                wpd.imageManager.initializeFileManager(wpdimages);
                return wpd.imageManager.loadFromFile(wpdimages[0], true);
            },
            (err) => {
                wpd.messagePopup.show(wpd.gettext("invalid-project"), err);
                wpd.loadDefaultImage();
            }
        ).then(() => cloudProject.getProjectJSON()).then((wpdjson) => {
            resumeFromJSON(wpdjson);
            wpd.tree.refresh();
            afterProjectLoaded();
        }).catch((err) => {
            console.log(err)
        });
    }

    function updateCloudProject() {
        // existing project
        if (gcloudProject != null) {
            gcloudProject.upload();
        }

        // new project

    }

    return {
        save: save,
        load: load,
        downloadJSON: downloadJSON,
        downloadProject: downloadProject,
        read: read,
        readProjectFile: readProjectFile,
        loadCloudProject: loadCloudProject,
        updateCloudProject: updateCloudProject,
        buildProjectTarBlob: buildProjectTarBlob
    };
})();
