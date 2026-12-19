import { useEffect, useState } from "react";
import { useStore } from "../context/AppStore";
import NotificationBell from "./NotificationBell";
import { TourHost } from "./AppTour";
import BecomeCleaner from "./BecomeCleaner";
import CleanerSetup from "./CleanerSetup";
import CompanySetup from "../screens/business/CompanySetup";
import RegisterCompany from "../screens/business/RegisterCompany";
import { useMyCompany } from "../screens/business/shared";
import { t } from "../lib/i18n";

export default function AppBar() {
  const { role, setRole, agentActivated, agentUnlocked, agentProfile, accountOpen, openAccount, agentBadge, customerBadge, accountTodo,
    company, companyUnlocked, accountKind, businessCustomer, guest, requireAccount, loggedIn, dataReady } = useStore();
  const staff = accountKind === "staff";
  const { data: mine } = useMyCompany(staff);
  const [becoming, setBecoming] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [companySetupOpen, setCompanySetupOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  useEffect(() => {
    if (loggedIn && dataReady && sessionStorage.getItem("guest-intent") === "agent") {
      sessionStorage.removeItem("guest-intent");
      if (!agentActivated) setBecoming(true);
    }
  }, [loggedIn, dataReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const agent = role === "agent";
  const biz = role === "business";
  // Business accounts start as customers; the Business tab enrols the company.
  const bizMode = (!!company || !!businessCustomer) && !agentActivated;
  const avatar = (bizMode && company?.logoUrl) || agentProfile.photoUrl;
  return (
    <div className="appbar">
      <div className="appbar__row">
        <button
          className={"profilebtn" + (accountOpen ? " active" : "")}
          onClick={openAccount}
          title={t("Account")}
          aria-label={t("Account")}
        >
          {avatar ? (
            <img className="profilebtn__img" src={avatar} alt={t("Account")} />
          ) : (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-3.9 3.6-6.5 8-6.5s8 2.6 8 6.5" />
            </svg>
          )}
          {accountTodo > 0 && !accountOpen && <span className="notifbadge notifbadge--ondark">{accountTodo > 9 ? "9+" : accountTodo}</span>}
        </button>
        {staff ? (
          <div className="companypill" aria-label={t("Your company")}>
            <span className="companypill__logo">
              {mine?.company.logoUrl ? <img src={mine.company.logoUrl} alt="" /> : (mine?.company.name || "·").slice(0, 1).toUpperCase()}
            </span>
            <span className="companypill__name">{mine?.company.name ?? ""}</span>
          </div>
        ) : (
        <div className="roletoggle">
          <button className={"roletoggle__cust" + (!agent && !biz ? " active" : "")} onClick={() => setRole("customer")}>
            <span>{t("Customer")}</span>
            {/* only when AWAY (agent/business view) — in customer view the Calendar pill shows it */}
            {(agent || biz) && customerBadge > 0 && <span className="notifbadge">{customerBadge > 9 ? "9+" : customerBadge}</span>}
          </button>
          {bizMode ? (
            <button className={"roletoggle__agent" + (biz ? " active agent" : "")}
              onClick={() => (!company ? setRegisterOpen(true) : companyUnlocked ? setRole("business") : setCompanySetupOpen(true))}>
              <span>{t("Business")}</span>
            </button>
          ) : (
            <button className={"roletoggle__agent" + (agent ? " active agent" : "")}
              onClick={() => (guest ? requireAccount("agent") : !agentActivated ? setBecoming(true) : agentUnlocked ? setRole("agent") : setSetupOpen(true))}>
              <span>{t("Agent")}</span>
              {/* Only surface the count here when the agent is AWAY (customer view).
                  On the agent side the Jobs pill already shows it, so showing both
                  would duplicate the number — one badge, on the side you're not in. */}
              {!agent && agentBadge > 0 && <span className="notifbadge">{agentBadge > 9 ? "9+" : agentBadge}</span>}
            </button>
          )}
        </div>
        )}
        <NotificationBell />
      </div>
      {becoming && <BecomeCleaner onClose={() => setBecoming(false)} />}
      {setupOpen && <CleanerSetup onClose={() => setSetupOpen(false)} />}
      {companySetupOpen && <CompanySetup onClose={() => setCompanySetupOpen(false)} />}
      {registerOpen && <RegisterCompany onClose={() => setRegisterOpen(false)} />}
      <TourHost />
    </div>
  );
}
