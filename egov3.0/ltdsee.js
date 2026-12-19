const schemaStatus = document.querySelector("#schema-status");
    const jsonInput = document.querySelector("#json-input");
    const validateButton = document.querySelector("#validate-button");
    const result = document.querySelector("#result");
    const errorsList = document.querySelector("#errors");
    const identificationSection = document.querySelector("#identification");
    const identificationFields = document.querySelector("#identification-fields");
    const calendarSection = document.querySelector("#calendar");
    const calendarHeading = document.querySelector("#calendar-heading");
    const calendarMessage = document.querySelector("#calendar-message");
    const calendarTable = document.querySelector("#calendar-table");
    const calendarBody = document.querySelector("#calendar-body");
    const calendarPeriodsSection = document.querySelector("#calendar-periods-section");
    const calendarPeriodsList = document.querySelector("#calendar-periods");
    const financialElementsSection = document.querySelector("#financial-elements");
    const amountsList = document.querySelector("#amounts");
    const fiscalDetailsSection = document.querySelector("#fiscal-details");
    const fiscalDetailsFields = document.querySelector("#fiscal-details-fields");
    const jsonTreeSection = document.querySelector("#json-tree-section");
    const jsonTree = document.querySelector("#json-tree");
    const roleDialog = document.querySelector("#role-dialog");
    const roleDialogHeading = document.querySelector("#role-dialog-heading");
    const roleDialogClose = document.querySelector("#role-dialog-close");
    const roleElementsList = document.querySelector("#role-elements");
    let validateData;
    let roleDetailsByNumber = new Map();
    let calculatedRoles = [];
    let fiscalLovByKey = new Map();
    let html;
    let render;
    let nothing;
    let DateTime;
    let dsvFormat;
    let JSONFormatter;
    let jsonFormatterPreviewConfigured = false;

    function clearRendered(container) {
      if (render) {
        render(nothing, container);
      } else {
        container.replaceChildren();
      }
    }

    function renderTableRows(container, rows) {
      render(html`${rows.map(row => {
        const values = Array.isArray(row) ? row : row.values;
        const className = Array.isArray(row) ? "" : row.className;
        const ariaLabel = Array.isArray(row) ? "" : row.ariaLabel;
        const onClick = Array.isArray(row) ? undefined : row.onClick;
        return html`<tr class=${className || nothing}
          tabindex=${onClick ? "0" : nothing}
          aria-label=${ariaLabel || nothing}
          @click=${onClick || nothing}
          @keydown=${onClick ? event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onClick();
            }
          } : nothing}>
          ${values.map(value => html`<td>${value}</td>`)}
        </tr>`;
      })}`, container);
    }

    function walkJson(value, callback) {
      if (Array.isArray(value)) {
        value.forEach(item => walkJson(item, callback));
        return;
      }
      if (!value || typeof value !== "object") {
        return;
      }
      for (const [key, child] of Object.entries(value)) {
        callback(key, child);
        walkJson(child, callback);
      }
    }

    function showResult(message, state) {
      result.textContent = message;
      result.className = `result ${state || ""}`;
      clearRendered(errorsList);
      errorsList.hidden = true;
      clearRendered(identificationFields);
      identificationSection.hidden = true;
      clearRendered(amountsList);
      financialElementsSection.hidden = true;
      clearRendered(fiscalDetailsFields);
      fiscalDetailsSection.hidden = true;
      jsonTree.replaceChildren();
      jsonTreeSection.hidden = true;
      calendarHeading.textContent = "Calendar";
      calendarMessage.hidden = true;
      calendarTable.hidden = true;
      clearRendered(calendarBody);
      calendarSection.hidden = true;
      clearRendered(calendarPeriodsList);
      calendarPeriodsSection.hidden = true;
    }

    function findFinancialElements(data, role) {
      const matches = [];
      walkJson(data, (key, child) => {
        if (key !== "financialElements" || !Array.isArray(child)) {
          return;
        }
        for (const element of child) {
          if (
            element &&
            typeof element.amount === "number" &&
            Array.isArray(element.roles) &&
            (role === undefined || element.roles.includes(role)) &&
            (role === undefined || typeof element.code === "string")
          ) {
            matches.push(element);
          }
        }
      });
      return matches;
    }

    function findFinancialElementTotals(data) {
      const totalsByRole = new Map();
      for (const element of findFinancialElements(data)) {
        for (const role of new Set(element.roles)) {
          const total = totalsByRole.get(role) || {
            amount: 0,
            count: 0,
            code: undefined
          };
          total.amount += element.amount;
          total.count += 1;
          total.code = total.count === 1 ? element.code : undefined;
          totalsByRole.set(role, total);
        }
      }
      return [...totalsByRole.entries()]
        .map(([role, total]) => ({ role, ...total }))
        .sort((a, b) => a.role - b.role);
    }

    function formatAmount(amount) {
      return new Intl.NumberFormat("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(amount / 100).replace(/,/g, " ");
    }

    function parseCsv(csv, delimiter) {
      return dsvFormat(delimiter).parse(csv.replace(/^\uFEFF/, ""));
    }

    function parseRolesCsv(csv) {
      const roleDetailsByNumber = new Map();
      const calculatedRoles = [];

      for (const row of parseCsv(csv, ";")) {
        const number = row.Nr.trim();
        const letter = row.Letter.trim();
        const description = row.Description.trim();
        const calc = row.Calc.trim();
        const role = Number(number);
        if (Number.isInteger(role) && role > 0 && letter) {
          roleDetailsByNumber.set(role, { letter, description });
        }
        if (!number && letter && calc) {
          calculatedRoles.push({ letter, description, calc });
        }
      }

      return { roleDetailsByNumber, calculatedRoles };
    }

    function parseFiscalLovCsv(csv) {
      const lovByKey = new Map();
      for (const row of parseCsv(csv, "|")) {
        const key = row.key.trim();
        const value = row.value.trim();
        const description = row.description.trim();
        if (key && value) {
          lovByKey.set(`${key}:${value}`, { description });
        }
      }

      return lovByKey;
    }

    function calculateRoleTotals(totals, calculatedRoles, roleDetailsByNumber) {
      const amountsByLetter = new Map();
      const calculatedByLetter = new Map(
        calculatedRoles.map(role => [role.letter, role])
      );
      const resolved = new Map();
      const resolving = new Set();

      for (const total of totals) {
        const roleDetails = roleDetailsByNumber.get(total.role);
        if (roleDetails) {
          amountsByLetter.set(roleDetails.letter, total.amount);
        }
      }

      function resolve(letter) {
        if (amountsByLetter.has(letter)) {
          return amountsByLetter.get(letter);
        }
        if (resolved.has(letter)) {
          return resolved.get(letter);
        }
        if (resolving.has(letter)) {
          throw new Error(`Circular role calculation involving ${letter}`);
        }

        const role = calculatedByLetter.get(letter);
        if (!role) {
          return 0;
        }

        resolving.add(letter);
        const formula = role.calc.replace(/\s/g, "");
        const terms = formula.match(/[+-]?[A-Z]/g) || [];
        if (terms.join("") !== formula) {
          throw new Error(`Invalid role calculation: ${role.calc}`);
        }

        let amount = 0;
        for (const term of terms) {
          const operator = term.startsWith("-") ? -1 : 1;
          const referencedLetter = term.replace(/^[-+]?/, "");
          amount += operator * resolve(referencedLetter);
        }

        resolving.delete(letter);
        resolved.set(letter, amount);
        return amount;
      }

      for (const role of calculatedRoles) {
        resolve(role.letter);
      }

      return resolved;
    }

    function formatFieldName(field) {
      return field.replace(/([A-Z])/g, " $1").trim();
    }

    function renderIdentification(data) {
      clearRendered(identificationFields);
      const rows = [];
      const groups = [
        ["Relation", data.relation],
        ["Enterprise", data.enterprise],
        ["NaturalPerson", data.naturalPerson]
      ];

      for (const [objectName, object] of groups) {
        if (!object || typeof object !== "object" || Array.isArray(object)) {
          continue;
        }

        for (const [field, value] of Object.entries(object)) {
          const rawValue = value !== null && typeof value === "object"
            ? JSON.stringify(value)
            : String(value);
          const lov = fiscalLovByKey.get(`${field}:${rawValue}`);
          rows.push([
            objectName,
            formatFieldName(field),
            lov?.description ? `${rawValue} - ${lov.description}` : rawValue
          ]);
        }
      }

      renderTableRows(identificationFields, rows);
      identificationSection.hidden = false;
    }

    function renderFiscalDetails(data) {
      clearRendered(fiscalDetailsFields);
      const rows = [];

      for (const feature of data.fiscalFeatures || []) {
        if (!feature || typeof feature !== "object" || Array.isArray(feature)) {
          continue;
        }

        for (const [field, value] of Object.entries(feature)) {
          const rawValue = value !== null && typeof value === "object"
            ? JSON.stringify(value)
            : String(value);
          const lov = fiscalLovByKey.get(`${field}:${rawValue}`);
          const description = lov?.description || "";
          rows.push([
            formatFieldName(field),
            description && description !== rawValue
              ? `${rawValue} - ${description}`
              : rawValue
          ]);
        }
      }

      renderTableRows(fiscalDetailsFields, rows);
      fiscalDetailsSection.hidden = false;
    }

    function renderJsonTree(data) {
      if (!jsonFormatterPreviewConfigured) {
        const getInlinePreview = JSONFormatter.prototype.getInlinepreview;
        JSONFormatter.prototype.getInlinepreview = function () {
          const value = this.json;
          const fields = value && typeof value === "object" && !Array.isArray(value)
            ? Object.values(value)
            : [];
          if (
            fields.length >= 5 ||
            fields.some(child => child !== null && typeof child === "object")
          ) {
            return "";
          }
          return getInlinePreview.call(this);
        };
        jsonFormatterPreviewConfigured = true;
      }

      const formatter = new JSONFormatter(data, 1, {
        hoverPreviewEnabled: true,
        hoverPreviewFieldCount: 5,
        hoverPreviewArrayCount: 0
      });
      const element = formatter.render();
      for (const preview of element.querySelectorAll(
        ".json-formatter-preview-text"
      )) {
        if (!preview.textContent || preview.textContent.endsWith("…")) {
          preview.remove();
        }
      }
      jsonTree.replaceChildren(element);
      jsonTreeSection.hidden = false;
    }

    function openRoleDialog(data, role) {
      roleDialogHeading.textContent = `Financial elements for role ${role}`;
      clearRendered(roleElementsList);
      const rows = [];

      for (const element of findFinancialElements(data, role)) {
        rows.push([
          element.code,
          fiscalLovByKey.get(`finCode:${element.code}`)?.description || "",
          formatAmount(element.amount)
        ]);
      }

      renderTableRows(roleElementsList, rows);
      roleDialog.showModal();
    }

    roleDialogClose.addEventListener("click", () => roleDialog.close());

    function getCalendarCodeColors(data) {
      const codes = [...new Set((data.services || []).map(service => service.type))]
        .sort();
      const colors = new Map();

      codes.forEach((code, index) => {
        colors.set(code, Math.round(index * 137.508) % 360);
      });

      return colors;
    }

    function renderCalendarPeriodList(services) {
      calendarPeriodsSection.hidden = services.length === 0;
      render(html`${services.map(service => {
        const description =
          fiscalLovByKey.get(`calendarType:${service.type}`)?.description;
        return html`
          <li>
            ${service.type}${description ? ` — ${description}` : ""}: 
            ${service.startDate} – ${service.endDate},
            ${service.numberOfHours / 100} h
          </li>
        `;
      })}`, calendarPeriodsList);
    }

    function renderCalendarEntry(service, codeColors) {
      const hue = codeColors.get(service.type);
      const backgroundColor = service.numberOfHours === 0
        ? `hsl(${hue}, 70%, 96%)`
        : `hsl(${hue}, 70%, 82%)`;
      const description =
        fiscalLovByKey.get(`calendarType:${service.type}`)?.description || "";

      return html`
        <div class="calendar-entry" style=${`background-color: ${backgroundColor}`}>
          <span>${service.numberOfHours / 100} h</span>
          <span class="calendar-entry-code" title=${description}>
            ${service.type}
          </span>
        </div>
      `;
    }

    function renderCalendar(data) {
      const periodStart = data.startDate;
      const periodEnd = data.endDate;
      const start = DateTime.fromISO(periodStart, { locale: "en-US" });
      const end = DateTime.fromISO(periodEnd, { locale: "en-US" });
      const codeColors = getCalendarCodeColors(data);

      const periodServices = (data.services || []).filter(
        service => service.endDate && service.endDate > service.startDate
      );
      renderCalendarPeriodList(periodServices);

      calendarSection.hidden = false;
      if (!start.hasSame(end, "month") || start.toMillis() > end.toMillis()) {
        calendarHeading.textContent = "Calendar";
        calendarMessage.textContent = "The calendar period must fall within one month.";
        calendarMessage.hidden = false;
        calendarTable.hidden = true;
        return;
      }

      calendarHeading.textContent = `Calendar — ${start.toFormat("LLLL yyyy")}`;
      calendarMessage.hidden = true;
      calendarTable.hidden = false;

      const monthStart = start.startOf("month");
      const mondayOffset = (monthStart.weekday + 6) % 7;
      const gridStart = monthStart.minus({ days: mondayOffset });
      const gridLength = Math.ceil((mondayOffset + start.daysInMonth) / 7) * 7;
      const weeks = Array.from({ length: gridLength / 7 }, (_, week) =>
        Array.from({ length: 7 }, (_, offset) =>
          gridStart.plus({ days: week * 7 + offset })
        )
      );

      render(html`${weeks.map(week => html`
        <tr>
          ${week.map(day => {
            const dayKey = day.toISODate();
            const outsideMonth = !day.hasSame(start, "month");
            const outsidePeriod = dayKey < periodStart || dayKey > periodEnd;
            const services = outsidePeriod ? [] : (data.services || []).filter(
              service => dayKey === service.startDate &&
                !(service.endDate && service.endDate > service.startDate)
            );
            const className = outsideMonth
              ? "calendar-day calendar-day-outside-month"
              : outsidePeriod
                ? "calendar-day calendar-day-outside-period"
                : "calendar-day";
            return html`<td class=${className}>
              <time datetime=${dayKey}>${day.day}</time>
              ${services.map(service =>
                renderCalendarEntry(service, codeColors)
              )}
            </td>`;
          })}
        </tr>
      `)}`, calendarBody);
    }

    function isAbsoluteUri(value) {
      if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) {
        return false;
      }

      try {
        return Boolean(new URL(value).protocol);
      } catch {
        return false;
      }
    }

    function useSchema(schema, source, Ajv2020) {
      const ajv = new Ajv2020({ allErrors: true, strict: false });
      ajv.addFormat("date", {
        type: "string",
        validate: value => DateTime.fromISO(value).toISODate() === value
      });
      ajv.addFormat("date-time", {
        type: "string",
        validate: value => DateTime.fromISO(value).isValid
      });
      ajv.addFormat("uri", { type: "string", validate: isAbsoluteUri });
      ajv.addFormat("int32", {
        type: "number",
        validate: value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
      });
      ajv.addFormat("int64", {
        type: "number",
        validate: value => Number.isSafeInteger(value)
      });
      validateData = ajv.compile(schema);
      validateButton.disabled = false;
      schemaStatus.textContent = `Schema loaded: ${source}`;
      showResult("Ready to validate.", "");
    }

    try {
      const [ajvModule, litModule, luxonModule, d3Module, formatterModule] =
        await Promise.all([
        import("https://esm.sh/ajv@8.17.1/dist/2020?bundle"),
        import("https://esm.sh/lit@3.0.2?bundle"),
        import("https://esm.sh/luxon@3.7.2?bundle"),
        import("https://esm.sh/d3-dsv@3.0.1?bundle"),
        import("https://esm.sh/json-formatter-js@2.5.23?bundle")
      ]);
      const { default: Ajv2020 } = ajvModule;
      ({ html, render, nothing } = litModule);
      ({ DateTime } = luxonModule);
      ({ dsvFormat } = d3Module);
      ({ default: JSONFormatter } = formatterModule);

      validateButton.addEventListener("click", () => {
        let data;
        try {
          data = JSON.parse(jsonInput.value);
        } catch (error) {
          showResult(`Invalid JSON: ${error.message}`, "failure");
          return;
        }

        if (validateData(data)) {
          const totals = findFinancialElementTotals(data);
          showResult( "Valid: the JSON matches the LTDS schema.", "success");
          renderIdentification(data);
          renderFiscalDetails(data);
          renderJsonTree(data);
          renderCalendar(data);

          if (totals.length === 0 && calculatedRoles.length === 0) {
            return;
          }

          financialElementsSection.hidden = false;
          const tableRows = totals.map((total) => {
            const roleDetails = roleDetailsByNumber.get(total.role);
            return {
              role: total.role,
              letter: roleDetails?.letter || String(total.role),
              description: roleDetails?.description || "",
              amount: formatAmount(total.amount),
              elements: total.count === 1
                ? `1 (${total.code})`
                : String(total.count),
              roleNumber: total.role
            };
          });

          const calculatedAmounts = calculateRoleTotals(
            totals,
            calculatedRoles,
            roleDetailsByNumber
          );

          for (const role of calculatedRoles) {
            tableRows.push({
              role: role.letter,
              letter: role.letter,
              description: role.description,
              amount: formatAmount(calculatedAmounts.get(role.letter) || 0),
              elements: "",
              roleNumber: undefined,
              calculated: true
            });
          }

          tableRows.sort((a, b) => a.letter.localeCompare(b.letter));

          renderTableRows(amountsList, tableRows.map(tableRow => {
            const onClick = tableRow.roleNumber === undefined
              ? undefined
              : () => openRoleDialog(data, tableRow.roleNumber);
            return {
              values: [
                tableRow.calculated ? "" : tableRow.role,
                `${tableRow.letter} - ${tableRow.description}`,
                tableRow.amount,
                tableRow.elements
              ],
              className: tableRow.calculated ? "calculated-role" : "",
              ariaLabel: onClick
                ? `Show financial elements for role ${tableRow.roleNumber}`
                : "",
              onClick
            };
          }));
          return;
        }

        showResult(`Invalid: ${validateData.errors.length} schema error(s).`, "failure");
        errorsList.hidden = false;
        render(html`${validateData.errors.map(error => {
          const path = error.instancePath || "/";
          return html`<li>${path}: ${error.message || error.keyword}</li>`;
        })}`, errorsList);
      });

      try {
        const schemaUrl = new URL(
          "./ltdsee_schema_validation_v1.0.5.json",
          window.location.href
        );
        const rolesCsvUrl = new URL(
          "./ltdsee_roles.csv",
          window.location.href
        );
        const fiscalLovCsvUrl = new URL(
          "./ltdsee_lov.csv",
          window.location.href
        );
        const response = await fetch(schemaUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        let rolesCsvError;
        try {
          const rolesCsvResponse = await fetch(rolesCsvUrl);
          if (!rolesCsvResponse.ok) {
            throw new Error(`HTTP ${rolesCsvResponse.status}`);
          }
          const parsedRoles = parseRolesCsv(await rolesCsvResponse.text());
          roleDetailsByNumber = parsedRoles.roleDetailsByNumber;
          calculatedRoles = parsedRoles.calculatedRoles;
          if (roleDetailsByNumber.size === 0) {
            throw new Error("No role mappings found");
          }
        } catch (error) {
          rolesCsvError = error;
        }

        let fiscalLovCsvError;
        try {
          const fiscalLovCsvResponse = await fetch(fiscalLovCsvUrl);
          if (!fiscalLovCsvResponse.ok) {
            throw new Error(`HTTP ${fiscalLovCsvResponse.status}`);
          }
          fiscalLovByKey = parseFiscalLovCsv(await fiscalLovCsvResponse.text());
          if (fiscalLovByKey.size === 0) {
            throw new Error("No fiscal LOV mappings found");
          }
        } catch (error) {
          fiscalLovCsvError = error;
        }

        useSchema(await response.json(), schemaUrl.pathname.split("/").pop(), Ajv2020);
        if (rolesCsvError) {
          schemaStatus.textContent +=
            ` Role letters unavailable: ${rolesCsvError.message}`;
        }
        if (fiscalLovCsvError) {
          schemaStatus.textContent +=
            ` Fiscal LOV unavailable: ${fiscalLovCsvError.message}`;
        }
      } catch (error) {
        schemaStatus.textContent = `Could not load the schema: ${error.message}`;
        showResult("Validation is unavailable until the schema loads.", "failure");
      }
    } catch (error) {
      schemaStatus.textContent =
        `Could not load Ajv, Lit, Luxon, D3, or JSON Formatter: ${error.message}`;
      showResult(
        "Ajv, Lit, Luxon, D3, and JSON Formatter require an internet connection to load from their CDN.",
        "failure"
      );
    }
